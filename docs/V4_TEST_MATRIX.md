# NCFA College Track & Field 27 — V4 Test Matrix

| Test Gate | Target | Automated / Visual Method | Result | Evidence |
|---|---|---|---|---|
| TypeScript check | 0 errors | `npx tsc --noEmit` | **PASS** | 0 errors |
| Physics & rules simtest | 16/16 | `npm run simtest` | **PASS** | 16/16 PASS |
| Biomechanics motiontest | 7/7 | `npm run motiontest` | **PASS** | 7/7 PASS (drift 0.00cm, 285/244/214/203/186 spm) |
| Production build | Clean bundle | `npm run build` | **PASS** | 1.36s |
| Feet / Spikes penetration | 0% foot skin poke | `?debug=athlete` `Feet/Spikes` close-up | **PASS** | Bare foot cut at `z=0.068*s_scale`; clean ankle entry |
| Male Rear singlet waistband | Zero Z-fighting | `?debug=athlete` `Rear` (`stand`) | **PASS** | Clean overlap (`offset_bot=0.0098` > shorts `0.0060`) |
| Male singlet chest text | No mirrored bleed | `?debug=athlete` `Face/Hair` & `3/4` | **PASS** | Single-surface shell (`Solidify` removed) |
| Hair matte shading & full head | Zero glossy sheen / zero bald heads | `?debug=athlete` `Face/Hair` + live 400m | **PASS** | `roughness=0.92-0.94`, isotropic normal, dark palette |
| Female ponytail drape | Natural downward drape | `?debug=athlete` `Side` | **PASS** | Curves downward naturally behind neck |
| Running hand orientation | Thumbs UP, palms INWARD | `?debug=athlete` `Side` + `Hands` | **PASS** | Neutral forearm yaw `0.0`, clean finger curl |
| Starting block hands behind line | Zero over-line / hover | `?debug=athlete` `Blocks` (`SET`) | **PASS** | Fingertips cleanly behind white line |
| Live 400m track lane lines | No black halo / stippling | Live `/?perf=1` 400m Night | **PASS** | `128 === 128`, `OutputPass` before SMAA, `uSharpen=0` |
| Live 400m runner shadows | Crisp across lane lines | Live `/?perf=1` 400m Night | **PASS** | `receiveShadow = true` on merged markings |
| Live 400m crowd diversity | Multi-colored fans | Live `/?perf=1` 400m Night | **PASS** | Fixed `#include <color_vertex>` shader mask |
| Night floodlighting | No dark-edged cones | Live `/?perf=1` 400m Night | **PASS** | Removed `floodBeams` cones, bloom `1.35 / 0.18` |
| Mobile 390×844 ladder/SIM-1X | Zero overlap / overflow | Browser `390×844` live race | **PASS** | `.live-ladder` top-right, 633px clear of `SIM 1X` |
| Starting block `SET` foot pitch | Flush against pedal pads | `?debug=athlete` `Blocks` (`SET`) | **PARTIAL / KNOWN** | Reverted inverted world-quat pitch; needs true pedal-normal IK |
| `SpeedSuit` running pelvis/chest | Zero fins / clipping | `?debug=athlete` `Side` (`run`) | **FAIL / KNOWN** | Rear pelvis fin + underarm poke remain on new SpeedSuit |
| Female `Half-Tights` outer thigh | Zero skin blotches | `?debug=athlete` `Side` (`stand`) | **FAIL / KNOWN** | Minor blotches on side thigh & exposed lower side waist |
| Mobile 390×844 `?perf=1` badge | Zero hint overlap | Browser `390×844` live race | **MINOR / KNOWN** | Debug `?perf=1` bar slightly covers bottom hint pill |
| Desktop perf target (`<=350 dc`, `<=750k tris`) | 55-60 FPS | Live `/?perf=1` 400m Night | **PARTIAL** | Cut `1257->532 dc`, `2.6M->1.68M tris` (`26-28 FPS` in webview) |
