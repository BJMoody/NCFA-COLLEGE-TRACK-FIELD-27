# NCFA College Track & Field 27 — Game Design & Architecture

> NCFA is a fictional collegiate governing body. All schools, names, and brass melodies in this project are original.

## 1. Tech Stack & Project Structure

- **Engine / Rendering:** Vanilla `three@0.180.0` (WebGL2, ACES Filmic tone mapping, PCF Soft shadows, `PMREMGenerator` IBL from procedural `Sky`, `EffectComposer` + `UnrealBloomPass` + `OutputPass`)
- **Language / Tooling:** TypeScript (strict mode), Vite 6, `tsx` (headless physics calibration)
- **Persistence:** Browser `localStorage` (`ncfa-next:settings`, `ncfa-next:pb100`) — zero backend required
- **Audio:** Procedural Web Audio API synthesizer (dynamic crowd roar, starter pistol, lane-panned footsteps, original 16-note brass fanfare) + Web Speech API starter calls

```text
ncfa-track-next/
  package.json
  tsconfig.json
  vite.config.ts               # Serves localhost:8080 (strictPort)
  index.html
  README.md
  docs/GAME_DESIGN.md
  public/
    models/athlete.glb         # Clean MakeHuman hm08 base, 19-bone Mixamo-named rig
    textures/track_normal.png
    textures/turf_albedo.png
  tools/blender/
    build_athlete_v2.py        # Headless Blender 5.1 asset builder
    assets/makehuman_base.obj
  scripts/
    simtest.ts                 # Headless 120 Hz SprintPhysics calibration
  src/
    main.ts                    # Bootstraps Game or ?debug=athlete
    styles/hud.css             # ESPN-style broadcast UI styles
    core/                      # Loop (120 Hz), Input (KB + Gamepad), StateMachine, Rng
    render/                    # Renderer (quality tiers + bloom), Lighting (afternoon/night)
    world/                     # Track (Mondo oval + blocks), Stadium (Hayward-inspired), Crowd
    athlete/                   # AthleteModel (GLB + fallback), ProceduralGait, AthleteDebug
    sim/                       # Pure TS SprintPhysics, AIRunner, Race, RaceStateMachine, Recorder
    camera/                    # CameraDirector (broadcast shots, chase, photo finish)
    ui/                        # Hud (score bug, rhythm meter, ticker), Screens (title/pause/results)
    audio/                     # AudioEngine (Web Audio synth)
    game/                      # Game orchestrator, data (schools, names, difficulty tables)
```

### Setup Commands

```bash
cd ncfa-track-next
npm install
npm run simtest   # Verify 100m physics calibration
npm run dev       # http://127.0.0.1:8080
npm run build     # Type-check + production bundle
```

Debug URLs:
- `http://127.0.0.1:8080/?debug=athlete` — Interactive rig/pose turntable viewer
- `http://127.0.0.1:8080/?quality=high|medium|low` — Force quality tier

---

## 2. Flagship Track Event: 100m Dash (Implemented)

### Input Philosophy (Skill-Based Rhythm, Not Button Mashing)
Presses are timestamped with `performance.now()` / `KeyboardEvent.timeStamp` and converted into exact simulation time inside the fixed 120 Hz accumulator. Frame rate never distorts timing accuracy. Spamming or mashing the same foot triggers a stumble penalty that degrades both velocity and rhythm.

### Control Scheme

| Action | Keyboard | Gamepad (Standard / PS5 / Xbox) | Touch |
| --- | --- | --- | --- |
| Left Foot Drive | `F` or `←` | `LT / L2` (analog > 0.5, release < 0.3), `LB / L1`, or D-Pad Left | `L` |
| Right Foot Drive | `J` or `→` | `RT / R2` (analog > 0.5, release < 0.3), `RB / R1`, or D-Pad Right | `R` |
| Tape Lean / Dip | `Space` | `A` / `Cross` | `LEAN` |
| Confirm / Skip Intro | `Enter` | `A` / `Cross` | Tap button |
| Back (Results → Title) | `Backspace` | `B` / `Circle` | Title button |
| Pause / Resume | `Esc` | `Start` / `Options` | — |
| Toggle Camera | `C` | `Y` / `Triangle` | — |
| Toggle Mute | `M` | — | — |

### Physics Model (`src/sim/SprintPhysics.ts`)

Each runner tracks `{ x, v, t, lastStepT, lastFoot, rhythm, fatigue, form, reaction, leanT, finished, finishTime, officialTime }`.

- **Stride length:**
  `stepLen(v, x) = clamp(0.95 + 0.125 * v, 1.0, 2.45) * (x < 10 ? 0.75 + 0.025 * x : 1.0)`
- **Target step period:**
  `period(v, x) = clamp(stepLen / max(v, 2.2), 0.19, 0.42)`
- **Timing error:**
  `err = (t - (lastStepT + period)) / period`
  - `|err| ≤ 0.12`: **PERFECT** (`q = 1.00`)
  - `|err| ≤ 0.28`: **GOOD** (`q = 0.75`)
  - `|err| ≤ 0.50`: **EARLY / LATE** (`q = 0.40`)
  - `|err| > 0.50`: **BAD** (`q = 0.15`, `form -= 0.08`)
  - Same foot twice: **STUMBLE** (`rhythm *= 0.7`, `v *= 0.97`, `form -= 0.12`)
- **Rhythm EMA:**
  `rhythm = 0.82 * rhythm + 0.18 * q`
- **Effective ceiling velocity:**
  `vEff = vmax * (1 + 0.006 * wind) * (0.78 + 0.22 * rhythm) * (1 - 0.075 * fatigue) * (0.9 + 0.1 * form)`
- **Acceleration & coasting:**
  - While `driving = (t - lastStepT) < 1.6 * period`:
    - If `v < vEff`: `v += (vEff - v) / (tau / (0.55 + 0.45 * rhythm)) * dt`
    - Else: `v -= (v - vEff) / 1.5 * dt`
  - Else (missed window / coasting): `v = max(0, v - 2.2 * dt)`
- **Lactic fatigue (after 50m):**
  `fatigue = min(1, fatigue + dt * 0.09 * (1.3 - endurance))`
- **Finish-line dip:**
  - `leanOffset = 0.25 * sin(π * clamp(leanT / 0.45, 0, 1))` while `0 ≤ leanT ≤ 0.45`, costing `0.9 m/s²` drag.
  - Pressing lean before `95m` applies an immediate `v *= 0.985` early-lean penalty.
- **Official FAT Finish:**
  - Torso position `x + 0.12 + leanOffset` crosses `100.0m`, linearly interpolated within the 120 Hz tick.
  - `officialTime = ceil(finishTime * 100) / 100`.

### Calibration Targets (Verified by `npm run simtest`)
| Test Case | Target Window | Measured |
| --- | --- | --- |
| Perfect bot (`vmax=11.35`, RT `0.14s`) | `9.95 – 10.45s` | `10.38s` (45 steps) |
| Average bot median (`err ~ N(0, 0.2)`) | `10.60 – 11.40s` | `10.88s` |
| Single-step coast | DNF within 30s | DNF (`4.22m`) |
| Varsity AI field (7 runners) | All `10.10 – 11.20s` | `10.49 – 10.88s` |

### AI Runner Model (`src/sim/AIRunner.ts`)
- Reaction time: `clamp(N(0.145, 0.018), 0.11, 0.22)`
- Difficulty tiers:
  - **Walk-On:** `vmax ∈ [10.50, 11.00]`, timing SD `0.17`
  - **Varsity:** `vmax ∈ [10.90, 11.45]`, timing SD `0.12`
  - **All-American:** `vmax ∈ [11.20, 11.75]`, timing SD `0.08`
- 70% probability of executing a finish-line dip between `98.5m` and `99.4m`.

### Race State Machine

```mermaid
stateDiagram-v2
    [*] --> TITLE
    TITLE --> INTRO_FLYOVER : Start Race
    INTRO_FLYOVER --> ATHLETE_INTROS : 5s or Enter
    ATHLETE_INTROS --> ON_YOUR_MARKS : All 8 lanes or Enter
    ON_YOUR_MARKS --> SET : 3.0s
    ON_YOUR_MARKS --> FALSE_START : Early step press
    SET --> GUN : Random 1.3-2.2s
    SET --> FALSE_START : Early step press
    GUN --> RUNNING : Instant
    RUNNING --> FALSE_START : Reaction < 0.100s
    RUNNING --> FINISHING : First runner crosses 100m
    FINISHING --> PHOTO_FINISH : All finish or 4.0s
    PHOTO_FINISH --> RESULTS : 2.5s freeze / Enter / skip
    FALSE_START --> ON_YOUR_MARKS : Casual 1st warning
    FALSE_START --> RESULTS : Strict or 2nd offense (DQ)
    RESULTS --> INTRO_FLYOVER : Race Again
    RESULTS --> TITLE : Backspace / Title
```

### Rules & Broadcast Cameras
- **False Start:** Any step before the gun, or reaction `< 0.100s`, fires the double-shot recall gun. Casual rules issue a yellow-card field warning on the first offense and red-card DQ on the second; Strict rules DQ immediately.
- **Wind Legality:** Wind is rolled per meet in `[-1.5, +2.6] m/s`. Marks with wind `> +2.0 m/s` are tagged `w` (wind-aided) and do not overwrite legal Personal Bests.
- **Camera Shot List:**
  1. `INTRO_FLYOVER` — Orbit radius `160m`, height `45m`, slow sweep
  2. `ATHLETE_INTROS` — Tight `30°` FOV slider along lanes 1–8 with lower-third cards
  3. `ON_YOUR_MARKS` / `SET` — Low front push-in (`x: 7 → 5m`, `y: 0.58m`) on player's lane
  4. `RUNNING` (Broadcast):
     - `0–2s`: Wide side track view
     - Lead `< 55m`: Dynamic rail cam (`leadX - 3, 1.8, 17.5`) with subtle handheld noise
     - `55–85m`: Head-on telephoto compression (`x = 170m`, dynamic FOV `3–22°`)
     - `> 85m`: High finish-line angle (`100, 5, 20`)
  5. `RUNNING` (Chase, toggle `C` / `Y`): Trailing over-the-shoulder `(playerX - 5.5, 2.2, laneZ + 0.6)`
  6. `PHOTO_FINISH`: `14°` narrow side angle on `x = 100m`, `0.25×` slow-motion replay freezing on winner torso crossing with projected finish line and lane time tags
  7. `RESULTS`: Slow celebratory orbit around the race winner

---

## 3. Technical Field Event Design: Pole Vault (Planned)

### Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Approach Stride Rhythm | `F / J` alternating | `LT / RT` alternating |
| Initiate Pole Drop | Hold `S` | Hold `LB / L1` |
| Plant & Takeoff | Press `Space` | Press `A / Cross` |
| Swing / Rock-Back (through bend) | Hold `Space` | Hold `A / Cross` |
| Release to Extension | Release `Space` | Release `A / Cross` |
| Turn & Push-Off | `W` or `↑` | `Y / Triangle` |
| Body Arch Over Bar | `A / D` or `← / →` | Left Stick X |

### State Machine
1. `SELECT_HEIGHT` — Choose opening/next bar height (or pass).
2. `READY` — Configure pole length, grip height (`h_grip`), and pole flex rating/stiffness `k`.
3. `APPROACH` — 16–18 stride rhythm build-up using the same timing engine as sprints, with a pole-carry ceiling (`0.93 * vmax`).
4. `POLE_DROP` — Must begin between 6 and 3 strides out. Dropping late penalizes plant timing.
5. `PLANT` — Measure takeoff foot relative to the ideal takeoff mark (`d_ideal ≈ 0.90 * h_grip` from the box back wall). `±0.15m` = perfect; taking off "under" spikes upward shock and kills efficiency; taking off "out" drops bend energy.
6. `TAKEOFF` — Athlete jumps upward while tip locks into the vault box.
7. `POLE_BEND` — Energy-storage spring model:
   - `E_in = 0.5 * m * v² * η_plant`
   - Chord compression derived from stiffness `k` vs `m * v²`.
   - Too soft → **blow-through** (pole over-bends horizontally toward the pit).
   - Too stiff → **stall** (if `E_in < E_required`, athlete rejects back onto the runway).
8. `ROCK_BACK` — Timing window (`±80 ms`) at peak bend to tuck hips behind the vertical line.
9. `EXTENSION` — Stored energy returns with `η_return ∈ [0.85, 0.95]` scaled by rock-back timing.
10. `TURN / PUSH_OFF` — Timed inversion & hand push adds `0.10 – 0.30m` above recoil peak.
11. `CLEARANCE` — Athlete modeled as 3 articulated capsules (upper torso, hips/thighs, shins) against the fiberglass bar cylinder. Arch input rotates hips upward to clear the apex. Contact impulse > threshold knocks the bar off the pegs.
12. `LANDING` — Ragdoll/pose settle onto the blue foam landing mat.
13. `RESULT` — `O` (clear), `X` (miss), `–` (pass); 3 attempts per height, vertical progression, countback tiebreaker.

### Worked Physics Example
Peak Center-of-Mass height:

```text
h_peak ≈ h_takeoffCoM + η * v² / (2g) + pushOff
where η = η_plant * η_return * stiffnessMatch
```

Given `v = 9.0 m/s`, `η = 0.92`, `g = 9.81 m/s²`, `h_takeoffCoM = 1.25 m`, `pushOff = 0.25 m`:
- Kinetic-to-potential rise: `0.92 * 81 / (2 * 9.81) ≈ 3.80 m`
- Takeoff CoM baseline: `+1.25 m`
- Push-off extension: `+0.25 m`
- **Estimated peak CoM height: `≈ 5.30 m`**

---

## 4. Roadmap

- **Phase 1 (Current Vertical Slice):** 100m Dash, Hayward-inspired stadium, animated crowd, procedural human rig, broadcast camera suite, photo finish, Web Audio engine.
- **Phase 2 (Track Expansion):** 200m/400m curve leaning & stagger starts, 110m/400m Hurdles (lead/trail leg timing windows), 4×100m / 4×400m blind exchange-zone relays, Distance (800m–10,000m + Steeplechase water jump splashes & drafting).
- **Phase 3 (Field Events):** Pole Vault (bending fiberglass pole physics), Long/Triple Jump (sand-pit particle bursts + foul board), High Jump (Fosbury Flop arch), Shot/Discus/Javelin/Hammer (rotational timing & wind drag).
- **Phase 4 (Deep Single-Player Modes):**
  - **Dynasty Mode:** DI scholarship budgets, HS recruiting pipeline, assistant coaches, facility upgrades, dual meets → Conferences → Nationals.
  - **Road to Glory:** 4-year athlete career balancing academics, training, fatigue, school/NCFA records, and Bowerman-style national awards.
  - **Quick Meet / Couch Multiplayer:** Device-assigned split-screen & pass-and-play using the existing `Input` queue architecture.
- **Phase 5 (Production Asset Drop-In):** Because `AthleteModel.ts` accepts any Mixamo-named rig (stripping the `mixamorig:` prefix), artist-sculpted or mocap-ready characters can be dropped directly into `public/models/athlete.glb` with zero code changes.
