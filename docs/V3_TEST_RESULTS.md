# NCFA College Track & Field 27 — V3 Verification & Test Results

**Branch:** `art/v3-championship-overhaul` (branched from `8daab58`; `main` untouched at `760bf32`)  
**Benchmark Bar:** *London 2012* minimum quality benchmark (100% original NCFA collegiate identity — zero Olympic marks, zero copied assets, zero third-party reference images bundled into `public/`).

## 1. Automated Verification Suite
- `npx tsc --noEmit`: **0 errors**
- `npm run simtest`: **16/16 PASS**
  - 100m Perfect bot: `10.38s` (`vmax=11.35 m/s`, `45 steps`)
  - 100m Average bot median: `10.88s`
  - 400m collegiate: `49.89s` · 800m: `120.93s` · 1500m: `247.77s` · 5000m: `896.31s`
  - Frame-rate independence: 100m spread `0.0819s`, 1500m spread `0.0248s` (`30/60/120 Hz`)
  - Strict-DQ integrity & 400m staggered starting-block sequence: **PASS**
- `npm run motiontest`: **7/7 PASS**
  - Full `MotionGraph` lifecycle: `MARKS -> SET -> BLOCK_CLEARANCE -> ACCELERATION -> RACE_GAIT -> FINISH_LEAN -> RUN_OUT -> WALK_TO_APRON -> POST_RACE_REACTION -> WALK_OFF`
  - Flight-phase duty cycles: `sprint=0.21`, `long_sprint=0.24`, `800m=0.26`, `1500m=0.28`, `5000m=0.30` vs `walk=0.58` (double-support)
  - `FootContactIK` stance drift: straight 100m `median=0.00cm p95=0.00cm`; curved 1500m (`22.7 km/h`) `median=0.00cm p95=0.00cm`
  - Post-race zero-slide gating (`react` & `recover` locked at `0.0 m/s`; `walk_to_apron` & `walk_off` coupled at `1.00 cycle/sec` @ `1.38 m/s`)
  - Curved `Recorder` ±π wrap-safe interpolation: **PASS**
  - Cadence-vs-velocity calibration (all 5 events): `sprint=285spm`, `long_sprint=244spm`, `800m=214spm`, `1500m=203spm`, `5000m=186spm`
- `npm run build`: **Succeeded cleanly in ~1.02s** (`dist/assets/index-*.js` ~`1,041 kB`)

## 2. Asset & Rig Verification
- **V3 Hybrid Sculpted Athletes (`tools/blender/v3/build_athletes_v3.py` -> `public/models/aaa/athlete_{male,female}_lod{0,1,2}.glb`):**
  - Welded supplied GLBs (`remove_doubles(0.001)` -> `0` boundary edges) + seamless `hm08` head graft via twist-free angle-sorted collar stitch.
  - Strict 2-eyeball filter (removed 36 accidental eyelash helper objects) with planar `-Y` UV projection onto realistic iris/pupil/sclera texture.
  - Verified Node binary GLB check: `AthleteBody`, `Hair_Curly`, and `helper-l-eye` all have `100/100` valid non-zero `WEIGHTS_0` with `0` duplicate `.001` joints (`58` bones total: `20` core + `30` fingers).
  - 13 Blender 5.1-safe shape keys (explicitly reset to `value=0.0`, including new `FaceLong`).
- **Consolidated 2-Material Spikes (`tools/blender/aaa/build_spikes.py` -> `public/models/aaa/spikes/*_lod{0,1,2}.glb`):**
  - All 10 spike models collapsed from `7+` materials down to **`2` materials** (`SpikeUpperMat` matte knit + `SpikePlateMat` glossy carbon/Pebax/pins) with baked `COLOR_0` vertex colors verified via Node (`~71%` fewer spike draw calls).

## 3. Measured Live Browser Performance (`?perf=1`)
| View / Tier | FPS | p95 Frame Time | Draw Calls | Triangles |
| --- | ---: | ---: | ---: | ---: |
| Desktop Title (`1440×900`) | `42 FPS` | `26.0 ms` | `1,257 dc` | `2,593k` |
| Desktop 400m Night Aerial (`1440×900`) | `35 FPS` | `33.4 ms` | `1,317 dc` | `2,619k` |
| Desktop 400m `ON YOUR MARKS` (`1440×900`) | `28 FPS` | `41.8 ms` | `1,005 dc` | `2,678k` |
| Desktop 400m Player Chase mid-race (`1440×900`) | `39–48 FPS` | `25.6–33.3 ms` | `552–679 dc` | `2,524k–2,658k` |
| **Mobile Title/Aerial (`390×844`, `?quality=mobile`)** | **`104 FPS`** | **`16.7 ms`** | **`401 dc`** | **`478k`** |

*Baseline comparison (`8daab58`): desktop mid-race improved from `25–31 FPS` / `723–1273 dc` up to `39–48 FPS` / `552–679 dc`.*

## 4. Live Browser Visual QC Findings
**Verified PASS:**
- **0 console errors** across all inspected pages (`?debug=athlete`, Title, 100m, 400m Night Franklin Field, Mobile).
- **V3 Hybrid Athletes (`?debug=athlete` & live 400m Night):** Seamless neck transition, crisp white sclera + brown irises + dark pupils, entire body/head/hair/apparel/spikes deform together with zero detachment, zero armpit wing flap on female `CropTopMesh`, `FrontBib` cleanly inside `CropTopMesh`, clean outer-thigh `HalfTightsMesh` in `sit_track`, active full-stride running form with attached pink `Aero Max Sprint 2` spikes and pins.
- **Stadium & Atmosphere:** Continuous 360° curved East/West tiered grandstands (fixed `DoubleSide` concrete risers & outer parapet radius after visual check caught curved wall clipping), staggered 400m starting blocks, NCFA lane-number wedge blocks, starter official & infield meet personnel (`MeetPersonnel.ts`), softer Fresnel night floodlight shafts, and illuminated Philadelphia skyline.
- **Curve Lane Lines:** Raised from `y=0.003` to `y=0.009` after live curved-lane check caught black stippling / Z-fighting.

**Honest Remaining Limitations (Follow-Up Candidates):**
1. Close-up zoomed `?debug=athlete` shots (`Feet/Spikes` / `Rear`) still show minor lateral side-foot/ankle skin poking through the narrow white spike upper, and `Hair_Curly` upper curl tufts catch subtle silvery grazing sheen under overhead directional light.
2. In `?debug=athlete` `SET`, fingertips hover a few cm above the yellow IK target spheres behind the white line.
3. Faint dark bounding-edge tint around the night floodlight additive cones remains slightly noticeable against the bright sky in aerial views.
4. At `390×844` mobile portrait width, a few HUD chips (top-right event chip, bottom controls bar, `?perf=1` badge) slightly overflow the right viewport edge.
5. Desktop aerial views still hit `~1,000–1,300 dc` (mostly instanced/multi-part stadium + city buildings outside the core race camera); mid-race chase is `552–679 dc`.
6. `/api/tts` returns `503` (expected offline/dev without TTS backend), handled cleanly without freezing races thanks to Phase 9 decoupled announcer clocks.
