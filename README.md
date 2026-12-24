# NCFA College Track & Field 27

A **Vite + TypeScript + Three.js** 3D collegiate track & field game built around skill-based rhythm & pacing physics, 5 NCAA-style events (`100m`, `400m`, `800m`, `1500m`, `5000m`), 4 iconic US collegiate venues with surrounding city skylines (`Hayward Classic`, `Franklin Field`, `Peach State Complex`, `Lone Star Stadium`), hybrid sculpted V3 athletes, contact-locked biomechanics, animated crowd, procedural Web Audio, and broadcast camera choreography.

> Original collegiate athletics universe (`NCFA`). Fictional school names, kits, branding, and synthesized fanfare.

## Quick Start

```bash
npm install
npm run simtest     # Run headless 120 Hz sprint & distance physics tests (16 checks)
npm run motiontest  # Run headless V3 locomotion, contact-IK & replay tests (7 checks)
npm run dev         # Serve on http://127.0.0.1:5173
npm run build       # Type-check + production Vite bundle
```

### Debug & Quality Flags
- `http://127.0.0.1:5173/?debug=athlete` — Interactive V3 athlete rig, hair, apparel, spike, pose & Foot-Contact IK inspector
- `http://127.0.0.1:5173/?perf=1` — Live FPS / p95 frame-time / draw-call / triangle overlay (`window.__ncfaPerf` & `window.__ncfaMotion`)
- `http://127.0.0.1:5173/?quality=ultra|high|medium|mobile` — Override rendering tier

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Left Foot Drive (100m) | `F` / `←` | `LT` / `LB` / D-Pad Left |
| Right Foot Drive (100m) | `J` / `→` | `RT` / `RB` / D-Pad Right |
| Tape Lean / Kick Surge | `Space` | `A` / `Cross` |
| Effort Up / Down (Distance) | `W` / `S` or `↑` / `↓` | Left Stick Y |
| Lane Break Out / In (Distance) | `D` / `A` or `→` / `←` | Left Stick X |
| Toggle Sim Speed (Distance) | `T` | — |
| Toggle Camera (`Broadcast` / `Chase` / `Tactical` / `Drone`) | `C` | `Y` / `Triangle` |
| Confirm / Skip Intro | `Enter` | `A` / `Cross` |
| Back (Results → Title) | `Backspace` | `B` / `Circle` |
| Pause | `Esc` | `Start` / `Options` |
| Mute Audio | `M` | — |

## Documentation
- V3 Baseline Audit: [`docs/V3_BASELINE.md`](docs/V3_BASELINE.md)
- V3 Execution Tracker: [`docs/V3_EXECUTION_TRACKER.md`](docs/V3_EXECUTION_TRACKER.md)
- V3 Verification Results: [`docs/V3_TEST_RESULTS.md`](docs/V3_TEST_RESULTS.md)
- Design Spec: [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)
