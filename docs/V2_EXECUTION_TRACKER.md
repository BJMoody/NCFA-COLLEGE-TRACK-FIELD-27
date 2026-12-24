# NCFA College Track & Field 27 — V2 Execution Tracker

**Branch:** `art/v2-corrective-rebuild` (`main` untouched)
**Status:** **V2 + V2.1 Corrective Rebuild Complete & Verified Live**

| Phase | Scope | Status | Verification |
|---|---|---|---|
| **0** | Audit, Git checkpoint & docs scaffolding | DONE | Committed `278eec9` |
| **1** | Real-world reference study & manifest | DONE | `docs/V2_REFERENCE_MANIFEST.json` |
| **2** | 58-bone rig, 5-finger hands, morph targets | DONE | `?debug=athlete` (`58` bones, `Fallback: false`) |
| **3** | 10 hairstyles, eyes, irises, slim brows, smooth skin | DONE | Blender renders + `?debug=athlete` close-up |
| **4** | Event-calibrated running biomechanics (`100m`–`5000m`) | DONE | `ProceduralGait.ts` + live 1500m (`21.8 km/h`) |
| **5** | Clip-free apparel (`Singlet`, `Crop`, `Shorts`, `HalfTights`, bibs) | DONE* | Zero spikes; `Shorts`/`Crop` clean (`HalfTights` minor extreme-bend note) |
| **6** | 10 distinct 3D track spike models | DONE | Attached to foot bones across LODs |
| **7** | PBR materials & 4 lighting presets incl. `Overcast` | DONE | Rebalanced skin exposure + `normalScale` |
| **8** | Crowd LODs, organic trees, stadium cleanup, water station | DONE | `2.7M -> 1.05M` tris, `21 -> 44–49 FPS` |
| **9** | Non-blocking announcer (`1800ms` timeout, monotonic intros) | DONE | Intros advance/skip independently of TTS |
| **10** | Strict race state machine, input guard & honest DQ/DNF | DONE | `simtest` PASS + live `— / DNF` screenshot |
| **11** | Interactive Photo Finish + slit-scan canvas strip | DONE | Persists `>4.2s`, Play/Pause/Scrub, posts hidden |
| **12** | Decluttered 4-button Home Screen + 3D `ATHLETE & GEAR` | DONE | Clean `1280×800` & `1440×900`, zero clipping |
| **13** | Tighter broadcast cameras + 3 modes + `gearPreview` | DONE | Live 1500m framing verified |
| **14** | Performance engineering (`60 Hz` loop, LODs, quality tiers) | DONE | `44–49 FPS`, `1.018×` real-time clock |
| **15** | Expanded `?debug=athlete` inspector | DONE | 10 hairs, apparel, 11 reactions, cams, skeleton toggle |
| **16** | Full browser QA (`100m` + `1500m`, `1280×800` & `1440×900`) | DONE | 0 console errors, 0 static 404s |
| **17** | Final build, simtest, live Vite server & report | DONE | `http://127.0.0.1:5173/` running |
| **18** | Independent per-athlete post-race recovery & reactions | DONE | `PostRaceBehaviour.ts` + 11 poses + `simtest` PASS |
| **19** | Live 1500m gait, dust clamp & real-time clock fix | DONE | `1.018×` clock, `44–49 FPS`, energetic stride |
| **20** | Event-specific stamina, fatigue & bounded readiness | DONE | `97–99%` stamina after 12s, `simtest` PASS |

*\*See `docs/V2_TEST_RESULTS.md` Section 4 for honest remaining limitations.*
