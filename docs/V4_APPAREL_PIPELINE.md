# NCFA College Track & Field 27 — V4 Apparel Pipeline

## Structural Replacement
Replaced V3's coarse diagonal face-predicate `extract_shell()` (+`9–15.5mm` inflated foam offset) with a true **bisect-plane tailored garment pipeline** in `tools/blender/v4/build_athletes_v4.py`:

- **`bmesh.ops.bisect_plane` Straight/Sculpted Cuts:** Horizontal waist, crop, shorts, and half-tights hems plus angled outward-normal armhole planes (`no_l = (+1, 0, 0.14)`, `no_r = (-1, 0, 0.14)`) produce razor-sharp, non-jagged edges.
- **Inward Solidified Hem Lip (`1.6mm`):** Real physical edge thickness on every neckline, armhole, waist hem, and leg opening.
- **Athletic Fit Offsets:**
  - `SingletMesh`: `4.8mm` upper / `4.4mm` waist
  - `CropTopMesh`: `4.6mm` upper / `4.2mm` underbust
  - `ShortsMesh`: `4.2mm` waistband / `6.4mm` leg hem (+`2.6mm` subtle split-short flare)
  - `HalfTightsMesh`: `3.8mm` waistband / `3.4mm` hem
  - `SpeedSuitMesh`: `4.0mm` upper / `3.8mm` hem (new one-piece sprint suit)
- **Flush Competition Bibs:** `FrontBibMesh` (`+4.2mm`), `RearBibMesh` (`+3.8mm`), `HipNumMesh` (`+3.4mm`) projected directly onto tight garment BVHs with matched torso/hip vertex weights.
- **Waist-Pulling Shader Removed:** Replaced the V3 singlet vertex shader `transformed.z -= ...` hem pull in `src/athlete/AthleteModel.ts` with subtle normal-tight micro-ripple (`<= 0.9mm`).
- **Modular Occlusion Integration:** `AthleteModel.configureMaterials()` automatically toggles `Body_CoreCovered`, `Body_Midriff`, and `Body_UpperThigh` per active outfit combination and supports layer visibility toggles in `?debug=athlete`.
