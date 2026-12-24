# NCFA College Track & Field 27 — V3 Baseline Audit

**Date:** 2026-12-23  
**Baseline Branch / Commit:** `feat/aaa-madden-franklin-overhaul` @ `8daab58`  
**Active V3 Branch:** `art/v3-championship-overhaul`  
**`main` Branch:** Untouched at `760bf32`

## Build & Test Baseline
- `npx tsc --noEmit`: **0 errors**
- `npm run simtest`: **16/16 PASS**
  - 100m Perfect bot: `10.38s` (`vmax=11.35 m/s`, `45 steps`)
  - 100m Average bot median: `10.88s`
  - 400m collegiate: `49.89s`
  - 800m collegiate: `120.93s`
  - 1500m collegiate: `247.77s`
  - 5000m collegiate: `896.31s`
  - 100m FPS independence: `spread=0.0819s` (`30/60/120 Hz`)
  - 1500m FPS independence: `spread=0.0248s` (`30/60/120 Hz`)
- `npm run build`: **Succeeded in 1.33s**
  - `dist/assets/index-BtRB4GGC.js`: `1,016.95 kB` (gzip `293.25 kB`)
  - `dist/assets/index-9oKDQ5fc.css`: `26.36 kB` (gzip `5.52 kB`)

## Asset Footprint Baseline (`public/models/aaa/`)
- `athlete_male_lod0.glb`: `9.07 MB` / `lod1`: `7.78 MB` / `lod2`: `7.57 MB`
- `athlete_female_lod0.glb`: `9.07 MB` / `lod1`: `7.77 MB` / `lod2`: `7.56 MB`
- `spikes/`: 10 models × 3 LODs (each currently exports 7 material primitives -> ~112 draw calls for 8 runners)
- `stadium/`: modular GLBs (currently cloned 14× per venue bay -> ~45–60 extra draw calls)
- `crowd/`: 16 archetypes × 2 LODs

## Supplied Offline V3 Authoring Inputs (`tools/blender/v3/assets/`, NOT in `public/`)
- `athletic-male-base-mesh.glb` (1.2 MB, sculpted musculature, straight A-pose, faceless head, unrigged)
- `athletic-female-base-mesh.glb` (1.2 MB, sculpted musculature, straight A-pose, faceless head, unrigged)
- `child-base-body-mesh.glb` (1.4 MB, reference / optional youth spectator only — NOT collegiate athletes)

## Known Defects Targeted by V3 Overhaul
1. **Locomotion & Contact:** No world-space stance-foot locking during running (`ProceduralGait` uses pure FK + `enforceFloorContact` clamp), causing potential foot skating; no explicit `BLOCK_CLEARANCE` phase or true `walk` gait for post-race apron walk/walk-off.
2. **Replay Accuracy:** `Recorder.ts` only stores straightaway `x` (`FIELDS = 6`), causing `Game.ts` replay to place runners on `laneCenterZ` straightaway even on curved 400m/800m/1500m/5000m races.
3. **Post-Race Sliding:** `Game.ts` interpolates `(drawX, drawZ)` during `recover` and `walk_off` while standing/kneeling/seated rather than gating translation to a real walking gait.
4. **Athlete Base Mesh & Hair:** Current MakeHuman `hm08` body has slightly pre-bent forearms and softer musculature than the supplied sculpted athletic base meshes. `Hair_Curly` has minor angular ribbon spikes near the front hairline; `HalfTightsMesh` pokes outer thigh slightly in `sit_track`; `FrontBibMesh` slightly overhangs `CropTopMesh`; minor rear heel collar skin poke in side view.
5. **Startup Blocking & LOD:** `Game.ts` awaits `preloadAllSpikes()` (30 GLBs) before starting. Distant runners switch spike LODs but do not switch full-body athlete LODs dynamically with camera-hero promotion.
6. **Stadium Bowl & Trackside Life:** East/West endzones have bare grass berms instead of continuous curved grandstands with spectators; lacks starter official, photographers, judges, lane-number wedge blocks, and live infield field-event props. Night floodlight cone edges show faint hard vertical fade boundaries.
7. **Performance:** Prior desktop build measured `723–1273` draw calls (`25–31 FPS` in built-in browser) and mobile `~550` draw calls (`36–38 FPS`) due to 7-material spikes and cloned stadium bays.
