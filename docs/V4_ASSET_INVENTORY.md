# NCFA College Track & Field 2027 — V4 Asset Inventory

## Pre-V4 Asset Sizes (Baseline @ `99a9980`)
### Athletes (`public/models/aaa/`) — REBUILT IN V4
| Asset | Pre-V4 Size | Issue | V4 Action |
|---|---:|---|---|
| `athlete_male_lod0.glb` | 9.6 MB | Un-pruned 10 hairstyles + 4 outfits, bare feet inside spikes, inflated garments | Rebuild via `tools/blender/v4/build_athletes_v4.py` |
| `athlete_male_lod1.glb` | 7.9 MB | Hair & apparel NOT decimated | Rebuild with full per-LOD decimation |
| `athlete_male_lod2.glb` | 7.7 MB | Hair & apparel NOT decimated (~73.6k tris!) | Rebuild with full per-LOD decimation + drop fine cards |
| `athlete_female_lod0.glb` | 9.8 MB | Same defects as male | Rebuild via `tools/blender/v4/build_athletes_v4.py` |
| `athlete_female_lod1.glb` | 8.0 MB | Hair & apparel NOT decimated | Rebuild with full per-LOD decimation |
| `athlete_female_lod2.glb` | 7.8 MB | Hair & apparel NOT decimated | Rebuild with full per-LOD decimation + drop fine cards |

### Source Base Inputs (`tools/blender/v3/assets/`)
- `athletic-male-base-mesh.glb` (sculpted welded athletic male base)
- `athletic-female-base-mesh.glb` (sculpted welded athletic female base)
- `child-base-body-mesh.glb` (reference mesh, unused by collegiate athletes)

### Spikes (`public/models/aaa/spikes/`) — PRESERVED & ALIGNMENT-VERIFIED
10 consolidated 2-material spike models (`lod0`/`lod1`/`lod2`): `ambition`, `avanti`, `dragonfly2`, `ldx`, `maxfly2`, `mdx`, `sdx`, `sp3`, `sp4`, `victory2` (total ~8.5 MB across 30 GLBs).

### Track Props (`public/models/aaa/track/`) — PRESERVED
- `starting_block.glb` (84 KB)
- `break_cone.glb` (15 KB)
- `lane_speaker.glb` (35 KB)
- `long_jump_pit.glb` (60 KB)
- `pole_vault_venue.glb` (49 KB)
- `throwing_cage.glb` (82 KB)
- `water_jump.glb` (121 KB)

### Stadium Modular GLBs (`public/models/aaa/stadium/`) — PRESERVED
- `hayward_canopy_bay.glb` (60 KB), `hayward_tower.glb` (231 KB)
- `franklin_brick_bay.glb` (11 KB), `franklin_tower.glb` (16 KB)
- `sanford_truss_bay.glb` (20 KB)
- `austin_colonnade_bay.glb` (15 KB), `austin_tower.glb` (15 KB)
- `floodlight_tower.glb` (174 KB), `scoreboard_truss.glb` (12 KB), `photo_finish_booth.glb` (15 KB)
- `grandstand_bay_lod0.glb` (41 KB), `grandstand_bay_lod1.glb` (13 KB)

### Crowd (`public/models/aaa/crowd/`) — PRESERVED (SHADER FIXED IN `Crowd.ts`)
- `spectators_lod0.glb` (188 KB), `spectators_lod1.glb` (85 KB)

## IP & Cleanliness Verification
Zero third-party reference images or London 2012 assets exist inside `public/`. All textures, uniforms, signage, and collegiate branding are original NCFA assets.
