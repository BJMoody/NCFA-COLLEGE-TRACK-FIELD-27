# NCFA College Track & Field 27 — V4 Biomechanics Spec

## Key Upgrades (`AthleteModel.ts`, `ProceduralGait.ts`, `Track.ts`)
1. **Sagittal Arm Carriage:** Reduced cross-body `inwardYaw` from `0.28 rad` → `0.01–0.055 rad` so arms pump cleanly cheek-to-hip without flapping across the chest.
2. **Neutral Anatomical Forearm Supination:** Applied `±0.78 rad` forearm pronation/supination during running so thumbs point up and palms face inward instead of backward.
3. **True Per-Finger Flexion Axes:** Replaced sideways `fwdLocal` curling in `setHandPose()` with `cross(boneDirChar, palmNormalChar)` computed per finger bone from rest geometry so all 30 finger bones curl naturally into the palm (`relaxed`, `sprint`, `distance`, `fist`, `blocks`, `knees`, `open`).
4. **Analytical Closed-Form Starting Block Solver (`applyBlockIK`):**
   - Measures real `upperArmLen` and `foreArmLen` per athlete rig.
   - `BlockContactTargets` in `Track.ts` now exposes explicit `frontPedalNormal` (`50°`), `rearPedalNormal` (`62°`), and `startLineWorld`.
   - `MARKS`: rear knee grounded pole, shoulders positioned directly over hand line (`wristY = 0.056m`, extended fingers pressing `y = 0.000m`).
   - `SET`: hips elevated **higher** than shoulders (`hipY = shoulderY + 0.14m`), torso sloped forward toward the start line, straight vertical arms pressing fingertips cleanly behind the white line, feet aligned parallel to pedal slopes (`-0.44` / `-0.52 rad`) with ankle target offset outward along true pedal normals.
5. **Headless Verification (`npm run motiontest`):** 7/7 PASS (`sprint=285spm`, `long_sprint=244spm`, `800m=214spm`, `1500m=203spm`, `5000m=186spm`, straight & curved foot drift `median=0.00cm`).
