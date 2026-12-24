# NCFA College Track & Field 27 — V2 Test Results

**Branch:** `art/v2-corrective-rebuild` (base commit `278eec9`, `main` untouched)
**Build Status:** `npx tsc --noEmit && npm run simtest && npm run build` — **EXIT 0**
**Live Dev Server:** `http://127.0.0.1:5173/`

## 1. Automated Simulation & Integrity Tests (`npm run simtest`)

| Test Case | Target | Actual | Status |
|---|---|---|---|
| 100m Perfect bot | 9.95–10.45s | `10.38s` (`raw=10.3734s`, `45` steps) | PASS |
| 100m Average bot median | 10.6–11.4s | `10.88s` (`[10.63, 10.70, 10.88, 10.97, 11.03]`) | PASS |
| 100m Single-step coast | DNF in 30s | `finished=false`, `x=4.22m` | PASS |
| 100m Varsity AI field | all 10.1–11.2s | `[10.60, 10.76, 10.49, 10.88, 10.60, 10.68, 10.84]` | PASS |
| 400m collegiate time | 44–53s | `49.89s` | PASS |
| 800m collegiate time | 103–122s | `120.93s` (`2:00.93`) | PASS |
| 1500m collegiate time | 215–250s | `247.77s` (`4:07.77`) | PASS |
| 5000m collegiate time | 780–910s | `896.31s` (`14:56.31`) | PASS |
| Phase 20 zero idle drain | stamina `1.000`, fatigue `0.000` | `stamina=1.000`, `fatigue=0.000` | PASS |
| Phase 20 1500m opening 400m | stamina `> 0.72` | `cruiseStamina=0.910` (`fatigue=0.079`) | PASS |
| Phase 20 overpacing penalty | hot `<` cruise `- 0.10` | `hot=0.677` vs `cruise=0.910` | PASS |
| 100m frame-rate independence | spread `< 0.15s` | `30Hz=10.455`, `60Hz=10.379`, `120Hz=10.373` (spread `0.0819s`) | PASS |
| 1500m frame-rate independence | spread `< 1.0s` | `30Hz=247.75`, `60Hz=247.77`, `120Hz=247.77` (spread `0.0248s`) | PASS |
| Phase 10 strict-DQ integrity | player `DQ/null`, AI `DNF/null` | `playerDQ=true`, `aiAllDNF=true` | PASS |
| Phase 18 post-race variety | ≥ 3 unique reactions | `4` unique (`arms_raised`, `kneel_one`, `hands_on_knees`, `sit_track`) | PASS |

**Result:** **15 / 15 PASS**

## 2. Live Browser Performance & Clock Fidelity (`?perf=1`, `1280×800` & `1440×900`)

| Metric | Pre-V2 Baseline | V2.1 Measured | Delta |
|---|---:|---:|---:|
| Live 1500m FPS | `~21 FPS` | **`44–49 FPS`** | **+110–133%** |
| Frame time p95 | `~47ms+` | **`25.6–25.9ms`** | **-45%** |
| Triangles | `~2.70M` | **`~1.05M`** | **-61%** |
| Draw calls | `575–606` | **`419–457`** | **-26%** |
| Race clock / wall clock (`1×`) | `~0.82×` (slow) | **`1.018×`** | **Real-time** |
| 1500m stamina after 12s (`72%` effort) | Severe drop | **`97–99%`** | Fixed |
| Console errors | `0` | **`0`** | Clean |
| Static asset 404s | `0` | **`0`** (50/50 loaded) | Clean |

## 3. Live Visual & Gameplay QA Verification

### `?debug=athlete` (V2.1)
- `Fallback mannequin: false` | `Bones: 58 (20 core + 30 fingers)` | `Spike: Aero Max Sprint 2 (true)`
- **PASS:** Zero upper-back vertex spikes across `3/4`, `Rear`, `marks`, `set`, `hands_on_knees`, `sit_track`.
- **PASS:** 5 individually articulated fingers with fingernails (no fused claws).
- **PASS:** Smooth skin without normal striations; crisp brown irises with dark limbal ring & catchlight; slim separated eyebrows; raised `Hair_Curly` curl clusters.
- **PASS:** Zero `CropTopMesh` / ribcage poke-through and zero `ShortsMesh` thigh poke-through in all tested poses.
- **PASS:** Natural relaxed arms in `stand`; shins/spikes stay cleanly above the ground plane in `sit_track`.

### Live Game (`?perf=1`)
- **PASS:** Decluttered 4-button Home Screen (`PLAY NOW`, `QUICK RACE`, `ATHLETE & GEAR`, `SETTINGS`). `?perf=1` badge anchored bottom-right with zero overlap.
- **PASS:** `ATHLETE & GEAR` right-side studio drawer hides main menu cleanly (zero ghosting), live 3D rotatable preview, clean camera snap back on `DONE`.
- **PASS:** `PLAY NOW` modal fits cleanly with zero clipped buttons at both `1280×800` and `1440×900`. All 4 lighting presets (`Afternoon`, `Golden Hour`, `Overcast`, `Night Finals`) render cleanly.
- **PASS:** Non-blocking `ATHLETE_INTROS` with `SKIP INTROS (SPACE / ENTER)` hint; scorebug/clock clear of top letterbox bar.
- **PASS:** Interactive `PHOTO_FINISH` stays open past 4.2s with Play/Pause, `0.1×/0.25×/0.5×`, scrubber slider, simulated line-scan slit-scan `<canvas>`, hidden finish gantry posts, centered `INSTANT REPLAY` badge, and manual `OFFICIAL RESULTS` button.
- **PASS:** Honest `OFFICIAL RESULTS` (`— | 4 | JORDAN CARTER | PACIFIC BAY | 1.267 | DNF`), commentary ticker hidden behind modal.
- **PASS:** Live **1500m** broadcast shows energetic collegiate distance stride at `21.8 km/h`, zero upper-back spikes across all 8 runners, tighter framing, hip numbers, and varied hairstyles.

## 4. Known Remaining Limitations (Honest Assessment)
- **Half-Tights extreme flexion:** `HalfTightsMesh` still shows thigh skin poke-through in extreme bent poses (`hands_on_knees`, `sit_track`); `ShortsMesh` is completely clean across all poses.
- **Starting block hand/knee IK:** `marks` and `set` postures approach the track cleanly without spikes, though hands/rear knee still hover slightly above the floor without full world-space 2-bone IK constraints.
- **1500m crowd & foliage:** Background spectators use optimized single-material blocky geometry (`16` draw calls total across `LOD0`/`LOD1`), and backstretch trees remain simple merged icosahedron canopies.
- **Draw calls & FPS headroom:** Live 1500m runs at `44–49 FPS` and `419–457` draw calls (`high` tier); `medium`/`low` quality tiers are available for locked 60 FPS on lower-spec GPUs.
- **Photo-finish mode:** Line-scan strip is an honest simulated torso-plane trace from 60 Hz recorded samples rather than a slit-scan camera render target.
- **Audio TTS:** `/api/tts` returns intermittent HTTP 503 externally; `Announcer.ts` falls back safely via a `1800ms` timeout + SpeechSynthesis/silent fallback so races never stall.
