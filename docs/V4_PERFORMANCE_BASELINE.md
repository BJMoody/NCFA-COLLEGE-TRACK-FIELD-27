# NCFA College Track & Field 2027 — V4 Performance Baseline

## Pre-V4 Measured Baseline (V3 @ `99a9980`, Recording A Live 400m Night)
- **Desktop Frame Rate:** ~37–40 FPS
- **Draw Calls:** ~600–1300
- **Rendered Triangles:** ~2.6M
- **Athlete GLB Size:** 9.6–9.8 MB (LOD0), 7.7–8.0 MB (LOD1/LOD2 — un-decimated hair & outfits)
- **Unbatched Scene Meshes:** `CityEnvironments.ts` (~71 meshes), `Stadium.ts` (~53 meshes)
- **Crowd:** `spectators_lod0/lod1.glb` (broken shader tint, sparse/repetitive look)

## V4 Target Budgets
| Category | Desktop Target | Mobile Target |
|---|---:|---:|
| Frame Rate | 55–60 FPS | 45–60 FPS |
| Draw Calls | <= 350 | <= 160 |
| Triangles | <= 750k | <= 280k |
| Active Athlete LOD0 Tris | <= 18k | <= 12k |
| Active Athlete LOD1 Tris | <= 7.5k | <= 5.5k |
| Active Athlete LOD2 Tris | <= 3.0k | <= 3.0k |
| Bloom Pass | threshold 1.35, strength 0.18 | Disabled |

## Verification Note
Post-V4 numbers will be measured directly from the live `?perf=1` HUD and recorded in `docs/V4_VISUAL_QA_REPORT.md`.
