# NCFA College Track & Field 2027 — V4: Project Redemption Implementation Plan

## Strategy: Vertical Slice First, Structural Fixes Only
V3 (`art/v3-championship-overhaul` @ `99a9980`) failed visual QA on both December 23 screen recordings (Recording A: Live 400m Gameplay; Recording B: Athlete Debug Viewer). Rather than patching surface symptoms, V4 structurally rebuilds every root-cause defective system on a dedicated branch (`art/v4-project-redemption`, leaving `main` @ `760bf32` and `art/v3-championship-overhaul` @ `99a9980` untouched).

## Strict IP & Quality Rules
- 100% original NCFA collegiate branding only — zero Olympic rings, London 2012 logos/uniforms/audio/assets, and zero third-party reference images bundled inside `public/`.
- Visual acceptance requires inspecting live running screenshots via `read_file` — compilation, GLB export, or zero console errors alone never count as pass.

## Vertical Slice Stages
1. **Stage 0 — Branch, Hygiene & Baseline Docs**
   - Create `art/v4-project-redemption`, update `.gitignore` (`*.blend1`, `**/__pycache__/`), document root causes, asset inventory, and baseline performance.
2. **Stage 1 — V4 Athlete, Tailored Apparel, Zero-Foot-Poke Spikes & Matte Hair**
   - `tools/blender/v4/build_athletes_v4.py`: terminate bare foot cleanly below ankle malleoli (`z = 0.068 * s_scale`) inside spike collar; bisect clean tailored garment loops via `bmesh.ops.bisect_plane`; split body into modular occlusion sub-meshes (`Body_Exposed`, `Body_CoreCovered`, `Body_Midriff`, `Body_UpperThigh`); rebuild `Hair_Curly` / `Hair_Afro` with matte volumetric curls; decimate **every** mesh (body, hair, apparel) across LOD1/LOD2.
   - `src/athlete/AthleteModel.ts`: modular body-mask toggling, remove waist-pulling singlet Z-offset shader, calibrate matte hair shading, prune unused hidden meshes on clone for live race athletes, expose layer/wireframe debug helpers.
3. **Stage 2 — Biomechanics, Neutral Hands/Wrists & Analytical Starting Blocks**
   - Fix neutral forearm supination (thumbs-up / palms inward during running; palms flat down on blocks), fix anatomical per-finger flexion axis (zero claw/paddle/sideways breaks), reduce `inwardYaw` to `<= 0.055`, sharpen event-distinct gaits (`100m`, `400m`, `800m`, `1500m`, `5000m`).
   - Replace `applyBlockIK()` with closed-form solver driven by real measured bone lengths so `SET` places hips **higher** than shoulders, fingertips touch `y = 0.000m` behind the white line, and feet align flush with pedal face normals.
   - Expand `scripts/motiontest.ts` with quantitative contact & posture assertions.
4. **Stage 3 — Track Markings, Stadium Architecture, Multi-Color Crowd, Lighting & Performance**
   - Match track curve tessellation (`128 === 128`), enable `receiveShadow = true` on matte chalk lane markings (`0xcfd3d6`, `depthWrite: false`, `polygonOffsetFactor: -2, polygonOffsetUnits: -4`).
   - Fix `Crowd.ts` shader (`shirtMask` evaluated inside `#include <color_vertex>` before `vColor` assignment) with 20+ school/neutral clothing colors.
   - Remove fake additive `floodBeams` cylinder cones, calibrate night bloom (`threshold: 1.35`, `strength: 0.18`), fix curved grandstand winding, upgrade campus facades, and merge/instance repeated static meshes in `CityEnvironments.ts` and `Stadium.ts`.
5. **Stage 4 — Mobile Responsive HUD, Debug Viewer Upgrade & Visual/Automated QA**
   - Fix portrait mobile overflow (`320–430px`) in `src/styles/hud.css`.
   - Upgrade `?debug=athlete` with wireframe, layer visibility toggles, lighting presets, `SpeedSuit`, and full close-up camera presets.
   - Run `tsc`, `simtest`, `motiontest`, `build`, and live browser visual QA across all acceptance gates, inspecting every screenshot before signing off.

## Performance Budgets
| Metric | Pre-V4 Baseline (V3) | V4 Target |
|---|---:|---:|
| Desktop FPS (live 400m night) | 37–40 FPS | 55–60 FPS |
| Desktop Draw Calls | 600–1300 | <= 350 |
| Desktop Triangles | ~2.6M | <= 750k |
| Active Athlete LOD0 Tris | ~92.5k (all hair/outfits loaded) | <= 18k |
| Active Athlete LOD2 Tris | ~73.6k (un-decimated hair/outfits) | <= 3.0k |
| Mobile Draw Calls | > 300 | <= 160 |
