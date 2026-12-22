# NCFA College Track & Field 27

A clean **Vite + TypeScript + Three.js** 3D collegiate track & field vertical slice (100m Dash) built around skill-based rhythm physics, Hayward-inspired stadium architecture, animated shader crowd, procedural Web Audio, and broadcast camera choreography.

> Fictional athletics universe (`NCFA`). Original school names, uniforms, and synthesized brass fanfare.

## Quick Start

```bash
cd ncfa-track-next
npm install
npm run simtest   # Run headless 120 Hz sprint physics calibration
npm run dev       # Serve on http://127.0.0.1:8080
npm run build     # Type-check + production Vite bundle
```

### Debug & Quality Flags
- `http://127.0.0.1:8080/?debug=athlete` — Interactive athlete rig & gait pose turntable
- `http://127.0.0.1:8080/?quality=high|medium|low` — Override shadow/bloom/crowd tier

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Left Foot Drive | `F` / `←` | `LT` / `LB` / D-Pad Left |
| Right Foot Drive | `J` / `→` | `RT` / `RB` / D-Pad Right |
| Tape Lean / Dip | `Space` | `A` / `Cross` |
| Confirm / Skip Intro | `Enter` | `A` / `Cross` |
| Back (Results → Title) | `Backspace` | `B` / `Circle` |
| Pause | `Esc` | `Start` / `Options` |
| Toggle Broadcast / Chase Cam | `C` | `Y` / `Triangle` |
| Mute Audio | `M` | — |

## Documentation & Drop-In Character Pipeline
- Full design spec (100m Dash physics/FSM + complete Pole Vault design + roadmap): [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)
- Character loader (`src/athlete/AthleteModel.ts`) accepts any standard **Mixamo-named rigged GLB** (stripping the `mixamorig:` prefix) dropped into `public/models/athlete.glb`.
