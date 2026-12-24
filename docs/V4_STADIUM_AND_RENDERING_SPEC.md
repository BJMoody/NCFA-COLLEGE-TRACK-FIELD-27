# NCFA College Track & Field 27 — V4 Stadium & Rendering Spec

## Track Surface & Lane Markings (`src/world/Track.ts`)
- Matched curve tessellation **128 === 128** across Mondo rubber surface and every lane line arc (eliminates chord-sagitta black Z-fighting stippling).
- Calibrated matte chalk-white lane paint (`0xcfd3d6`, `roughness: 0.88`, `metalness: 0.0`, `depthWrite: false`, `polygonOffsetFactor: -2`, `polygonOffsetUnits: -4`, `renderOrder: 2`).
- Enabled **`receiveShadow = true`** on merged painted markings so runner shadows fall crisply right across lane lines.

## Crowd Multi-Color Shader Fix (`src/world/Crowd.ts`)
- Moved `float shirtMask = uv.x < 0.5 ? 1.0 : 0.0;` directly inside `#include <color_vertex>` (executing before `vColor` consumer instead of `#include <begin_vertex>`, which runs after in Three.js r180).
- Expanded spectator palette with 14 collegiate/neutral fan tones (navy jackets, charcoal hoodies, burgundy, forest green, olive, muted gold, denim, cream, rust, plum, slate, black) blended with school primary/secondary accents.

## Night Lighting, Architecture & Campus (`Stadium.ts`, `Lighting.ts`, `CityEnvironments.ts`)
- Removed fake additive geometric `floodBeams` cylinder cones (eliminates sharp dark night sky edges).
- Calibrated night bloom in `Lighting.ts`: `exposure: 0.98`, `threshold: 1.35`, `strength: 0.18` (only emissive fixtures & scoreboards bloom — zero glowing lane lines or jerseys).
- Fixed curved endzone grandstand index winding to face cleanly inward toward the track without relying on `DoubleSide` band-aid; added 12 instanced original NCFA collegiate upper-rim pennant flags per curve stand.
- Softened campus brick window glow in `CityEnvironments.ts` (`emissiveIntensity: 0.56` glass / `0.34` mid-rise & brick).
