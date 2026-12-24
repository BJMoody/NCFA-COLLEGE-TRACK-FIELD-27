# NCFA College Track & Field 27 — V4 Character Pipeline

## Builder Script
`tools/blender/v4/build_athletes_v4.py`

## Source Inputs & Outputs
- **Inputs:** `tools/blender/v3/assets/athletic-{male,female}-base-mesh.glb` (welded watertight via `remove_doubles(0.001)`) + `hm08` head/eyeballs (`helper-l-eye` / `helper-r-eye` strictly filtered, planar `-Y` iris UVs).
- **Editable Blends:** `tools/blender/v4/out/athlete_male_v4.blend`, `tools/blender/v4/out/athlete_female_v4.blend`.
- **Runtime GLBs (uncompressed, no Draco):** `public/models/aaa/athlete_{male,female}_lod{0,1,2}.glb`.

## Key V4 Structural Upgrades
1. **Clean Ankle Termination (`z_cut = 0.068 * s_scale`):** All bare foot geometry below the ankle collar is cleanly bisected and removed via `bmesh.ops.bisect_plane`, capped, and tapered smoothly inside `r <= 0.030 * s_scale`. **0.000% bare foot geometry exists inside any spike upper.**
2. **Modular Body-Region Occlusion:** Split into `Body_Exposed` (always ON, includes eyebrows material slot 1), `Body_CoreCovered` (OFF when clothed), `Body_Midriff` (ON only for `crop`), and `Body_UpperThigh` (ON only for `shorts`).
3. **Matte Sculpted Hair (`Hair_Curly` & `Hair_Afro`):** Replaced flat silvery alpha cards and scattered icospheres with subdivided continuous multi-frequency FBM curl/coil volume with smooth feathered hairline boundaries (`roughness: 0.82`, `metalness: 0.0`, `sheen: 0.02`).
4. **Full Per-LOD Decimation:** LOD1 (`0.46`) and LOD2 (`0.22`) decimate **every** mesh (body masks, all 10 hairstyles, all 5 outfits), plus runtime `pruneUnusedMeshes: true` in live races removes 9 unused hairstyles and inactive outfits per athlete.
5. **Measured Triangle Counts:**
   - Male: LOD0 `42,999` active / `122,114` total | LOD1 `19,136` active / `51,525` total | LOD2 `9,482` active / `24,963` total
   - Female: LOD0 `44,503` active / `115,944` total | LOD1 `19,931` active / `49,107` total | LOD2 `9,865` active / `23,814` total
6. **58-Bone Mixamo-Compatible Rig:** Preserved exact bone hierarchy with 30 articulated finger bones and 13 Blender 5.1-safe shape keys (every non-`Basis` key explicitly reset to `value = 0.0`).
