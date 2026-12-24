# NCFA College Track & Field 27 — V2 Test Results

*To be populated upon Milestone 6 automated testing and live browser verification.*

## Automated Checks (`npm run simtest` & `npm run build`)
- Pending V2 Milestone 6 run.

## Live Browser QA (`http://127.0.0.1:5173/`)
- `?debug=athlete` (hands, face, eyes, 10 hairstyles, apparel LOD0/1/2, block contacts, post-race poses): Pending.
- `?perf=1` Men's 100m Dash (`1280×800`): Pending.
- `?perf=1` Men's 1500m Run (`1280×800` & `1440×900`): Pending.
- Strict DQ integrity & non-blocking announcer audio tests: Pending.

## Performance Comparison
| Metric | Pre-V2 Baseline (`481c58b` / 1500m QA) | V2 Result |
|---|---:|---:|
| 1500m FPS | 21 FPS (`p95 50.0ms`) | Pending |
| Draw Calls | 575–606 dc | Pending |
| Triangles | 2,697k–2,738k tris | Pending |
| Sim Clock Rate | ~0.82× (`7.84s / 9.5s`) | Target `1.00×` |
