# NCFA College Track & Field 27 — V4 Visual QA Report (Honest Audit)

## Branch & Checkpoints
- **Branch:** `art/v4-project-redemption` (branched from `art/v3-championship-overhaul` @ `99a9980`; `main` untouched @ `760bf32`).
- **Automated Checks:** `tsc --noEmit` 0 errors, `simtest` 16/16 PASS, `motiontest` 7/7 PASS, `vite build` 1.36s.

## Major Confirmed Visual Wins (Verified via `read_file` on Live Browser Screenshots)
1. **Zero Foot-Through-Spike Penetration:** Terminating bare foot geometry cleanly below `z = 0.068 * s_scale` inside the spike collar eliminated all lateral midfoot/heel skin poke across standing and running poses.
2. **Tailored Singlet & Waistband (Male Rear & Front):** Removing the `Solidify` double shell eliminated mirrored "HAWTHORNE" text bleed-through and dark inner seams. Increasing singlet waist overlap (`offset_bot = 0.0098`) eliminated rear yellow/green waistband Z-fighting cleanly.
3. **Matte Full-Head Hair & Natural Ponytail:** Isotropic matte hair normal (`roughness: 0.92–0.94`, `sheen: 0.0`) eliminated the glossy plastic highlight on `Hair_Curly`. Fixing `hairPalette` in `src/sim/Race.ts` eliminated bald/skin-colored heads across all live runners. Rebuilding `Hair_Ponytail` produced a natural downward gravity drape.
4. **Running Hand Orientation:** Removing erroneous `±0.78 rad` forearm yaw restored natural thumbs-up / palms-inward running hands with anatomical finger curl.
5. **Crisp Track Lane Lines & Shadows:** Matching curve tessellation (`128 === 128`), enabling `receiveShadow = true`, removing normalMap micro-aliasing on lane paint, and moving `OutputPass()` before `CinematicPostShader`/`SMAAPass` (`uSharpen = 0.0`) eliminated black stippling and HDR unsharp halos.
6. **Multi-Color Stadium Crowd & Night Atmosphere:** Fixing `Crowd.ts` `#include <color_vertex>` restored 14+ varied collegiate/neutral fan shirt colors. Removing fake `floodBeams` additive cones eliminated hard dark edges against the night sky.
7. **Mobile Portrait `390×844` Layout:** Zero horizontal overflow; `.live-ladder` moved to top-right (`633px` clear of `SIM 1X (T)`); improved `.dist-badge.speed` dark contrast pill.

## Honest Remaining Known Defects (Not Hidden)
1. **`SpeedSuit` Pelvis Fin & Underarm Poke (P1):** The newly added one-piece `SpeedSuitMesh` still exhibits a vertical mesh fold/fin at the rear pelvis and underarm skin poke during high-flexion sprint (`Phase 0.25`). Default `Singlet` + `Shorts` are clean.
2. **Female `Half-Tights` Side-Thigh Skin Blotches (P1):** Minor brown skin poke-through blotches appear on the outer side thigh of `HalfTightsMesh` and exposed lower side waist in `stand` side view due to residual body-mask overlap vs tight offset.
3. **Starting Block `SET` Exact Pedal-Normal Alignment & Back Clipping (P1):** The inverted world-quaternion spike pitch (`+46°/+56°`) was reverted back to safe shin-relative upright angles (`-0.18/-0.22 rad`), keeping shoes upright, though exact flush pedal-pad seating and minor upper-back skin poke in deep `SET` crouch still need a dedicated Pass 4 IK/morph pass.
4. **Performance Budget Gap:** Draw calls dropped **58%** (`1257 → 522–534 dc`) and triangles dropped **35%** (`2.6M → 1.68M tris`). However, desktop target (`<= 350 dc`, `<= 750k tris`) is not yet fully met — further batching of `CityEnvironments.ts` / `Stadium.ts` static buildings and instanced props is needed. (Live software-rendered browser webview measured `26–28 FPS`, `p95 ~42ms`.)
5. **Non-Blocking TTS 503s:** Local `/api/tts` returned HTTP 503 during athlete intros (gracefully handled with zero race stalls).
6. **Minor Mobile `?perf=1` Overlap:** The optional debug `?perf=1` bar overlaps the bottom ~7px of the control hint pills at `390×844` when enabled.

## Measured Performance Summary
| Metric | Pre-V4 (V3) | V4 Live 400m Night (`?perf=1`) |
|---|---:|---:|
| Draw Calls (1280×720) | ~1257 | **522–534** |
| Triangles (1280×720) | ~2.6M (`2153k+`) | **1679k–1692k** |
| Athlete LOD2 Total Tris | ~73.6k | **19.3k–19.4k** (`8.2k–8.6k` active) |
| Athlete GLB Size (LOD2) | 7.7–7.8 MB | **5.5–5.6 MB** |
| Live Console Errors | 0 | **0** |
