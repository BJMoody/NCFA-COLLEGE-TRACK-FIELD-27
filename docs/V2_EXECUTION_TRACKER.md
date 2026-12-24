# NCFA College Track & Field 27 — V2 Execution Tracker

| Phase | Scope | Status | Notes |
|---|---|---|---|
| 0 | Audit & preserve repo, create `art/v2-corrective-rebuild` & V2 docs | DONE | Branch from `481c58b`; `main` untouched |
| 1 | Study real-world reference pack & build provenance manifest | DONE | Inspected defect shots, 1500m QA sequence, NCAA/World Athletics/EA refs |
| 2 | Rebuild athlete system (58-bone rig, 30 finger bones, morphs, builds) | IN PROGRESS | `build_athletes_v2.py` |
| 3 | Hair (10 hairstyles), realistic UV faces, eyes & expressions | IN PROGRESS | `build_athletes_v2.py` + `AthleteModel.ts` |
| 4 | Reference-driven biomechanics (100/400/800/1500/5000m, blocks, hands) | PENDING | `ProceduralGait.ts` |
| 5 | Clip-free separate apparel meshes, crop/halftights, separate bibs | PENDING | `build_athletes_v2.py` + `JerseyTextures.ts` |
| 6 | Track spikes verification & pedal contact alignment | PENDING | Reuse verified 10 3D spike GLBs + block contact IK |
| 7 | Lighting & rendering (`afternoon`, `golden`, `overcast`, `night`, skin) | PENDING | `Lighting.ts`, `Renderer.ts` |
| 8 | Stadium fallback cleanup, foliage trees, crowd optimization | PENDING | `build_crowd.py`, `Crowd.ts`, `Track.ts`, `Stadium.ts` |
| 9 | Non-blocking announcer, `/api/tts` timeout, intro skip | PENDING | `Announcer.ts`, `Game.ts` |
| 10 | Race state machine, input guard & strict-DQ integrity | PENDING | `Race.ts`, `Game.ts` |
| 11 | Interactive photo finish + slit-scan line-scan timing strip | PENDING | `Game.ts`, `Screens.ts` |
| 12 | Decluttered Home Screen, Play Now flow & 3D Athlete & Gear studio | PENDING | `Screens.ts`, `hud.css` |
| 13 | Tightened broadcast cameras & 3 live camera modes | PENDING | `CameraDirector.ts` |
| 14 | 60 FPS performance engineering & accurate telemetry | PENDING | `Crowd.ts`, `Renderer.ts`, `Stadium.ts` |
| 15 | Expanded `?debug=athlete` inspector (skeleton, cams, poses, hands) | PENDING | `AthleteDebug.ts` |
| 16 | Automated `simtest` expansion & multi-res browser QA | PENDING | `scripts/simtest.ts` + browser subagents |
| 17 | Final build, launch `http://127.0.0.1:5173/`, report | PENDING | Keep dev server alive |
| 18 | Dynamic post-race athlete behaviour & navigation zones | PENDING | `PostRaceBehaviour.ts` |
| 19 | Live 1500m gait fix, 60 Hz clock fidelity, broadcast framing | PENDING | `Loop.ts`, `ProceduralGait.ts`, `CameraDirector.ts` |
| 20 | Event-specific stamina, fatigue & bounded start readiness | PENDING | `DistancePhysics.ts`, `SprintPhysics.ts` |
