"""
Next-Gen Blender 5.1 Athlete Builder for NCFA College Track & Field 27.

Builds REAL 3D layered athletic clothing & equipment instead of painted skin:
  - Underlying clean anatomical Skin mesh (MakeHuman hm08 + optional male target)
  - Separate 3D SingletMesh (boundary-smoothed collar/armholes/hem + Solidify fabric thickness
    + clean planar front/back UVs for pro collegiate jersey textures)
  - Separate 3D ShortsMesh (boundary-smoothed waist/thigh hems + Solidify fabric thickness)
  - Sculpted 3D aerodynamic Track Spikes (upper + Pebax SpikePlate + 6 metallic SpikePins per foot)
    enclosing each foot completely with side-profile UVs for Maxfly 2, Dragonfly 2 Elite,
    Victory 2, Prime SP4, Ambition, and MD-500 textures
  - Separate smooth 3D HairMesh cap + sculpted 3D Eyebrows for lifelike facial expression
  - Exact joint-centroid 19-bone Mixamo-named armature
"""
import bmesh
import math
import os
import sys
import tempfile
import bpy
import mathutils

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
BASE_OBJ = os.path.join(SCRIPT_DIR, "assets", "makehuman_base.obj")
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    target_path = None
    out_path = os.path.join(OUT_DIR, "athlete.glb")
    preview_prefix = "preview"
    i = 0
    while i < len(argv):
        if argv[i] == "--target" and i + 1 < len(argv):
            target_path = argv[i + 1]
            i += 2
        elif argv[i] == "--out" and i + 1 < len(argv):
            out_path = argv[i + 1]
            i += 2
        elif argv[i] == "--preview" and i + 1 < len(argv):
            preview_prefix = argv[i + 1]
            i += 2
        else:
            i += 1
    return target_path, out_path, preview_prefix


def apply_morph_target(base_obj_path, target_path, out_obj_path):
    deltas = {}
    with open(target_path, "r", encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            parts = s.split()
            if len(parts) >= 4:
                deltas[int(parts[0])] = (float(parts[1]), float(parts[2]), float(parts[3]))
    applied = 0
    v_idx = 0
    with open(base_obj_path, "r", encoding="utf-8") as src, open(out_obj_path, "w", encoding="utf-8") as dst:
        for line in src:
            if line.startswith("v "):
                d = deltas.get(v_idx)
                if d is not None:
                    p = line.split()
                    dst.write(f"v {float(p[1])+d[0]:.6f} {float(p[2])+d[1]:.6f} {float(p[3])+d[2]:.6f}\n")
                    applied += 1
                else:
                    dst.write(line)
                v_idx += 1
            else:
                dst.write(line)
    print(f"MORPHED: {applied}/{len(deltas)} deltas applied")


def make_mat(name, color, roughness=0.5, metalness=0.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1.0)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metalness
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
    return mat


def vertex_centroid(obj):
    mw = obj.matrix_world
    verts = obj.data.vertices
    if not verts:
        return mw.translation.copy()
    acc = mathutils.Vector((0.0, 0.0, 0.0))
    for v in verts:
        acc += mw @ v.co
    return acc / len(verts)


def match_joint_name(obj_name):
    s = obj_name.lower()
    idx = s.find("joint-")
    if idx < 0:
        return None
    return s[idx:].split(".")[0]


def smooth_shell_boundaries(obj, iterations=5, factor=0.5):
    """Smooth boundary loops of an extracted clothing/hair shell to remove polygon sawtooth!"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    # Smooth boundary vertices heavily and interior slightly so seams curve cleanly
    for _ in range(iterations):
        boundary_verts = {v for v in bm.verts if v.is_boundary}
        new_pos = {}
        for v in boundary_verts:
            nbrs = [e.other_vert(v) for e in v.link_edges if e.other_vert(v).is_boundary]
            if len(nbrs) >= 2:
                avg = sum((n.co for n in nbrs), mathutils.Vector()) / len(nbrs)
                new_pos[v] = v.co.lerp(avg, factor)
        for v, p in new_pos.items():
            v.co = p

    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def extract_shell_from_body(
    body_obj,
    name,
    face_predicate,
    mat,
    thickness=0.0055,
    smooth_iters=6,
    interior_smooth_iters=0,
    drape_top_z=None,
    drape_bottom_z=None,
    drape_top_offset=0.0022,
    drape_bottom_offset=0.0022,
):
    """Duplicate faces matching face_predicate into an independent 3D draped Solidified mesh."""
    bm_src = bmesh.new()
    bm_src.from_mesh(body_obj.data)
    bm_src.faces.ensure_lookup_table()

    bm_out = bmesh.new()
    vert_map = {}

    for f in bm_src.faces:
        c = f.calc_center_median()
        if not face_predicate(c.x, c.y, c.z, f.normal):
            continue
        new_verts = []
        for v in f.verts:
            nv = vert_map.get(v.index)
            if nv is None:
                off = drape_top_offset
                if drape_top_z is not None and drape_bottom_z is not None and drape_top_z > drape_bottom_z:
                    # 0 at shoulders, 1 at loose bottom hem
                    t = max(0.0, min(1.0, (drape_top_z - v.co.z) / (drape_top_z - drape_bottom_z)))
                    off = drape_top_offset + (drape_bottom_offset - drape_top_offset) * (t ** 1.15)
                nv = bm_out.verts.new(v.co + v.normal * off)
                vert_map[v.index] = nv
            new_verts.append(nv)
        try:
            nf = bm_out.faces.new(new_verts)
            nf.smooth = True
        except ValueError:
            pass

    bm_src.free()
    mesh = bpy.data.meshes.new(name)
    bm_out.to_mesh(mesh)
    bm_out.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)

    if len(obj.data.vertices) > 0:
        # Lock boundary during interior smoothing so shoulder straps NEVER pinch/shrink!
        if interior_smooth_iters > 0:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bm.verts.ensure_lookup_table()
            for _ in range(interior_smooth_iters):
                new_pos = {}
                for v in bm.verts:
                    if v.is_boundary:
                        continue
                    nbrs = [e.other_vert(v) for e in v.link_edges]
                    if len(nbrs) >= 2:
                        avg = sum((n.co for n in nbrs), mathutils.Vector()) / len(nbrs)
                        new_pos[v] = v.co.lerp(avg, 0.55)
                for v, p in new_pos.items():
                    v.co = p
            bm.to_mesh(obj.data)
            bm.free()
            obj.data.update()

        smooth_shell_boundaries(obj, iterations=smooth_iters, factor=0.52)
        mod = obj.modifiers.new("FabricThickness", "SOLIDIFY")
        mod.thickness = thickness
        mod.offset = 1.0
        mod.use_rim = True
        mod.use_even_offset = True
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        for p in obj.data.polygons:
            p.use_smooth = True

    return obj


def build_track_spike(name_prefix, ankle_p, foot1_p, foot2_p, mat_upper, mat_plate, mat_pin):
    """Build a sculpted aerodynamic track spike shoe enclosing the foot, with Pebax plate & 6 pins."""
    heel_y = ankle_p.y + 0.052
    toe_y = foot2_p.y - 0.038
    cx = ankle_p.x
    length = abs(heel_y - toe_y)
    mid_y = 0.5 * (heel_y + toe_y)
    ankle_z = ankle_p.z

    # Create tapered aerodynamic upper from a subdivided sphere sculpted around the foot
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1.0, location=(cx, mid_y, 0.048))
    upper = bpy.context.active_object
    upper.name = f"{name_prefix}_Upper"

    for v in upper.data.vertices:
        lx, ly, lz = v.co.x, v.co.y, v.co.z
        # Map ly in [-1..1] (-1 = toe toward -Y, +1 = heel toward +Y)
        t_toe = max(0.0, min(1.0, (1.0 - ly) * 0.5))  # 0 at heel, 1 at toe

        # Width profile: snug heel, widest forefoot ball, sleek tapered toebox
        w_profile = 0.046 + 0.013 * math.sin(t_toe * math.pi * 0.92) - 0.016 * (t_toe ** 3)
        sx = lx * w_profile
        sy = ly * (length * 0.52)

        # Flat sole underside
        if lz >= 0.0:
            h_profile = 0.072 * (1.0 - 0.65 * (t_toe ** 1.18))
            sz = lz * h_profile - 0.004
        else:
            sz = max(-0.042, lz * 0.045)
        toe_spring = 0.010 * (max(0.0, t_toe - 0.72) / 0.28) ** 2
        # Local coords ONLY (object location is already at (cx, mid_y, 0.048)!)
        v.co = mathutils.Vector((sx, sy, sz + toe_spring))

    upper.data.update()
    upper.data.materials.clear()
    upper.data.materials.append(mat_upper)

    # Clean lateral/medial side-profile UVs (u: 0=heel -> 1=toe, v: 0=sole -> 1=collar)
    uv_layer = upper.data.uv_layers.active or upper.data.uv_layers.new(name="UVMap")
    for poly in upper.data.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            co = upper.data.vertices[upper.data.loops[li].vertex_index].co
            world_y = mid_y + co.y
            world_z = 0.048 + co.z
            uu = max(0.01, min(0.99, (heel_y - world_y) / max(0.05, length)))
            vv = max(0.01, min(0.99, (world_z - 0.006) / 0.098))
            uv_layer.data[li].uv = (uu, vv)

    # Sculpted Pebax carbon spike plate beneath forefoot/midfoot
    plate_y = mid_y - length * 0.14
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, plate_y, 0.011))
    plate = bpy.context.active_object
    plate.name = f"{name_prefix}_Plate"
    plate.scale = (0.088, length * 0.72, 0.010)
    bpy.ops.object.transform_apply(scale=True)
    plate.data.materials.clear()
    plate.data.materials.append(mat_plate)
    for p in plate.data.polygons:
        p.use_smooth = True

    # 6 metallic pyramid spike pins under the forefoot ball
    pins = []
    for px_off in (-0.026, 0.0, 0.026):
        for py_off in (-0.032, 0.018):
            pin_y = foot1_p.y + py_off
            bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.0038, radius2=0.0008, depth=0.009, location=(cx + px_off, pin_y, 0.0035))
            pin = bpy.context.active_object
            pin.rotation_euler = (math.pi, 0, 0)
            bpy.ops.object.transform_apply(rotation=True)
            pin.data.materials.clear()
            pin.data.materials.append(mat_pin)
            pins.append(pin)

    return [upper, plate] + pins


def build_eyebrows(eye_l, eye_r, mat_hair, s_scale):
    brows = []
    for side_tag, ec, sx in [("L", eye_l, 1.0), ("R", eye_r, -1.0)]:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(ec.x + sx * 0.002, ec.y - 0.016 * s_scale, ec.z + 0.022 * s_scale))
        b = bpy.context.active_object
        b.name = f"Eyebrow_{side_tag}"
        b.scale = (0.032 * s_scale, 0.010 * s_scale, 0.0065 * s_scale)
        b.rotation_euler = (0.12, -sx * 0.14, sx * 0.08)
        bpy.ops.object.transform_apply(rotation=True, scale=True)
        # Bevel softly via subdivision
        sub = b.modifiers.new("Smooth", "SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        bpy.ops.object.modifier_apply(modifier=sub.name)
        for p in b.data.polygons:
            p.use_smooth = True
        b.data.materials.clear()
        b.data.materials.append(mat_hair)
        brows.append(b)
    return brows


def main():
    target_path, out_path, preview_prefix = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    obj_to_import = BASE_OBJ
    tmp_obj = None
    if target_path and os.path.exists(target_path):
        fd, tmp_obj = tempfile.mkstemp(suffix=".obj", prefix="ncfa_morph_")
        os.close(fd)
        apply_morph_target(BASE_OBJ, target_path, tmp_obj)
        obj_to_import = tmp_obj

    try:
        try:
            bpy.ops.wm.obj_import(filepath=obj_to_import, use_split_objects=True, use_split_groups=True)
        except TypeError:
            bpy.ops.wm.obj_import(filepath=obj_to_import, use_split_objects=True)
    finally:
        if tmp_obj and os.path.exists(tmp_obj):
            os.remove(tmp_obj)

    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    body_obj = None
    eye_objs = []
    joint_centroids = {}
    to_delete = []

    for o in objs:
        nm = o.name.lower()
        jname = match_joint_name(nm)
        if jname is not None:
            joint_centroids[jname] = vertex_centroid(o)
            to_delete.append(o)
        elif nm == "body" or nm.endswith(".body") or nm.endswith("_body") or (nm.startswith("body") and "helper" not in nm):
            if body_obj is None or len(o.data.vertices) > len(body_obj.data.vertices):
                if body_obj is not None:
                    to_delete.append(body_obj)
                body_obj = o
            else:
                to_delete.append(o)
        elif nm in ("helper-l-eye", "helper-r-eye") or nm.endswith(".helper-l-eye") or nm.endswith(".helper-r-eye"):
            eye_objs.append(o)
        else:
            to_delete.append(o)

    if body_obj is None:
        print("ERROR: Could not locate body mesh!", file=sys.stderr)
        sys.exit(2)

    bpy.ops.object.select_all(action="DESELECT")
    for o in to_delete:
        o.select_set(True)
    bpy.ops.object.delete()

    kept = [body_obj] + eye_objs
    for o in kept:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    target_height = 1.86 if target_path else 1.74
    zs = [v.co.z for v in body_obj.data.vertices]
    z_min, z_max = min(zs), max(zs)
    scale_f = target_height / (z_max - z_min)
    pelvis_raw = joint_centroids["joint-pelvis"]
    tx, ty, tz = -pelvis_raw.x, -pelvis_raw.y, -z_min

    def xform(vec):
        return mathutils.Vector(((vec.x + tx) * scale_f, (vec.y + ty) * scale_f, (vec.z + tz) * scale_f))

    for o in kept:
        for v in o.data.vertices:
            v.co = xform(v.co)
        o.data.update()

    # Enhanced athletic muscle sculpting (both male & female!) + relaxed cupped runner hands
    def smooth01(a, b, val):
        t = max(0.0, min(1.0, (val - a) / (b - a)))
        return t * t * (3.0 - 2.0 * t)

    def bell(z, center, half_w):
        d = abs(z - center) / half_w
        return 0.0 if d >= 1.0 else (0.5 + 0.5 * math.cos(math.pi * d))

    sh_l = joint_centroids["joint-l-shoulder"]
    sh_r = joint_centroids["joint-r-shoulder"]
    el_l = joint_centroids["joint-l-elbow"]
    el_r = joint_centroids["joint-r-elbow"]
    ha_l = joint_centroids["joint-l-hand"]
    ha_r = joint_centroids["joint-r-hand"]
    sx_sh_l = xform(sh_l)
    sx_sh_r = xform(sh_r)
    sx_el_l = xform(el_l)
    sx_el_r = xform(el_r)
    sx_ha_l = xform(ha_l)
    sx_ha_r = xform(ha_r)
    sx_kn_z = 0.5 * (xform(joint_centroids["joint-l-knee"]).z + xform(joint_centroids["joint-r-knee"]).z)
    sx_ul_z = 0.5 * (xform(joint_centroids["joint-l-upper-leg"]).z + xform(joint_centroids["joint-r-upper-leg"]).z)
    sx_an_z = 0.5 * (xform(joint_centroids["joint-l-ankle"]).z + xform(joint_centroids["joint-r-ankle"]).z)
    sx_sh_z = 0.5 * (sx_sh_l.z + sx_sh_r.z)
    s_tmp = target_height / 1.83

    for v in body_obj.data.vertices:
        z, x, y = v.co.z, v.co.x, v.co.y
        ax = abs(x)
        if target_path:
            # Male V-taper + broad shoulders + defined pecs
            sh_w = bell(z, 1.38, 0.24) * (1.0 - smooth01(0.24, 0.36, ax))
            v.co.x *= 1.0 + 0.095 * sh_w
            hip_w = bell(z, 0.98, 0.22) * (1.0 - smooth01(0.18, 0.28, ax))
            v.co.x *= 1.0 - 0.07 * hip_w
            chest_z = bell(z, 1.34, 0.14)
            chest_x = bell(ax, 0.07, 0.11)
            front_m = smooth01(-0.04, -0.10, y)
            if chest_z > 0.0 and chest_x > 0.0 and front_m > 0.0 and y < -0.075:
                blend = 0.72 * chest_z * chest_x * front_m
                v.co.y = y + (-0.105 - y) * blend
            # Upper traps definition
            trap_w = bell(z, sx_sh_z + 0.055 * s_tmp, 0.065 * s_tmp) * bell(ax, 0.095 * s_tmp, 0.06 * s_tmp)
            v.co.z += 0.011 * s_tmp * trap_w
        else:
            # Subtle athletic female track physique (toned shoulders & athletic legs)
            sh_w = bell(z, sx_sh_z, 0.18 * s_tmp) * smooth01(0.10 * s_tmp, 0.18 * s_tmp, ax)
            v.co.x *= 1.0 + 0.03 * sh_w

        # Defined deltoid caps (both builds)
        delt_amp = (0.012 if target_path else 0.006) * s_tmp
        for sp in (sx_sh_l, sx_sh_r):
            d_sh = (v.co - sp).length
            if d_sh < 0.095 * s_tmp:
                dw = 0.5 + 0.5 * math.cos(math.pi * d_sh / (0.095 * s_tmp))
                v.co.x += math.copysign(delt_amp * dw, v.co.x)
                v.co.z += delt_amp * 0.45 * dw

        # Sculpted athletic quad/hamstring bulge on mid-thigh
        quad_z = bell(z, sx_kn_z + 0.56 * (sx_ul_z - sx_kn_z), 0.14 * s_tmp)
        if quad_z > 0.0 and ax > 0.03 * s_tmp and ax < 0.24 * s_tmp:
            qa = (0.010 if target_path else 0.006) * s_tmp * quad_z
            if y < 0.0:
                v.co.y -= qa * 1.15  # quad sweep forward
            else:
                v.co.y += qa * 0.72  # hamstring sweep back

        # Sculpted gastrocnemius calf definition
        calf_z = bell(z, sx_an_z + 0.64 * (sx_kn_z - sx_an_z), 0.095 * s_tmp)
        if calf_z > 0.0 and ax > 0.02 * s_tmp and ax < 0.22 * s_tmp and y > -0.02:
            v.co.y += (0.011 if target_path else 0.007) * s_tmp * calf_z

        # Relaxed athletic half-cupped runner hands (curl splayed fingers softly inward)
        for hp, ep, side_sign in ((sx_ha_l, sx_el_l, 1.0), (sx_ha_r, sx_el_r, -1.0)):
            arm_dir = (hp - ep).normalized()
            rel = v.co - hp
            proj = rel.dot(arm_dir)
            if proj > 0.025 * s_tmp and (v.co - hp).length < 0.16 * s_tmp:
                curl_t = min(1.0, (proj - 0.025 * s_tmp) / (0.10 * s_tmp))
                # Curl fingertips gently inward toward midline & slightly forward (-Y)
                v.co.x -= side_sign * 0.024 * s_tmp * (curl_t ** 1.35)
                v.co.y -= 0.018 * s_tmp * (curl_t ** 1.4)
                v.co.z += 0.008 * s_tmp * (curl_t ** 1.3)

    body_obj.data.update()

    joints = {k: xform(v) for k, v in joint_centroids.items()}
    body_z_max = (z_max + tz) * scale_f
    s_scale = target_height / 1.83

    # Materials (names match AthleteModel.ts contract)
    mat_skin = make_mat("Skin", (0.42, 0.26, 0.17), roughness=0.46, coat=0.10)
    mat_singlet = make_mat("Singlet", (0.09, 0.22, 0.52), roughness=0.72)
    mat_shorts = make_mat("Shorts", (0.05, 0.07, 0.14), roughness=0.68)
    mat_spikes = make_mat("Spikes", (0.95, 0.22, 0.10), roughness=0.32, coat=0.25)
    mat_plate = make_mat("SpikePlate", (0.14, 0.16, 0.19), roughness=0.26, metalness=0.55)
    mat_pins = make_mat("SpikePins", (0.85, 0.87, 0.90), roughness=0.18, metalness=0.92)
    mat_hair = make_mat("Hair", (0.04, 0.03, 0.025), roughness=0.78)
    mat_headband = make_mat("Headband", (0.95, 0.80, 0.12), roughness=0.82)
    mat_sleeve = make_mat("ArmSleeve", (0.08, 0.12, 0.20), roughness=0.68)
    mat_eye = make_mat("Eye", (0.92, 0.90, 0.86), roughness=0.18, coat=0.45)
    mat_iris = make_mat("Iris", (0.06, 0.04, 0.03), roughness=0.12, coat=0.55)

    # Set underlying body strictly to Skin (shrink bare foot skin slightly inside shoes so zero toes poke out!)
    ankle_z = 0.5 * (joints["joint-l-ankle"].z + joints["joint-r-ankle"].z)
    knee_z = 0.5 * (joints["joint-l-knee"].z + joints["joint-r-knee"].z)
    upperleg_z = 0.5 * (joints["joint-l-upper-leg"].z + joints["joint-r-upper-leg"].z)
    hip_z = joints["joint-pelvis"].z
    shoulder_z = 0.5 * (joints["joint-l-shoulder"].z + joints["joint-r-shoulder"].z)
    clavicle_z = 0.5 * (joints["joint-l-clavicle"].z + joints["joint-r-clavicle"].z)
    neck_z = joints["joint-neck"].z
    eye_l = joints.get("joint-l-eye", mathutils.Vector((0.03, -0.08, body_z_max - 0.13)))
    eye_r = joints.get("joint-r-eye", mathutils.Vector((-0.03, -0.08, body_z_max - 0.13)))
    eye_z = 0.5 * (eye_l.z + eye_r.z)
    eye_y = 0.5 * (eye_l.y + eye_r.y)
    thigh_mid_z = knee_z + 0.52 * (upperleg_z - knee_z)

    waist_z = hip_z + 0.062 * s_scale
    jersey_top_z = shoulder_z + 0.062 * s_scale

    # Tuck bare toes/feet inside sculpted shoes cleanly
    for v in body_obj.data.vertices:
        if v.co.z < ankle_z + 0.008 * s_scale:
            foot_cx = joints["joint-l-ankle"].x if v.co.x >= 0 else joints["joint-r-ankle"].x
            v.co.x = foot_cx + (v.co.x - foot_cx) * 0.48
            v.co.y = (v.co.y + 0.025) * 0.72 if v.co.y < -0.04 else v.co.y * 0.85
            v.co.z = max(0.024, v.co.z)
    body_obj.data.update()

    body_obj.data.materials.clear()
    body_obj.data.materials.append(mat_skin)
    for p in body_obj.data.polygons:
        p.use_smooth = True
        p.material_index = 0

    # --- Build REAL 3D Layered Clothing & Hair Shells ---
    # Soften singlet strap width slightly so shoulders stay flat and crisp (no pinch!)
    def is_singlet(x, y, z, _n):
        ax = abs(x)
        if not (waist_z - 0.018 < z <= jersey_top_z and ax < 0.215 * s_scale):
            return False
        if z > shoulder_z - 0.08 * s_scale and ax > 0.174 * s_scale:
            return False
        if z > clavicle_z + 0.03 * s_scale and not (0.062 * s_scale <= ax <= 0.148 * s_scale):
            return False
        if z > clavicle_z - 0.078 * s_scale and ax < 0.064 * s_scale:
            return False
        if z > shoulder_z - 0.138 * s_scale and ax > 0.146 * s_scale:
            return False
        return True

    singlet_obj = extract_shell_from_body(
        body_obj,
        "SingletMesh",
        is_singlet,
        mat_singlet,
        thickness=0.0055,
        smooth_iters=12,
        interior_smooth_iters=16,
        drape_top_z=jersey_top_z,
        drape_bottom_z=waist_z - 0.018,
        drape_top_offset=0.0115,
        drape_bottom_offset=0.022,
    )

    # Clean planar front/back UVs on SingletMesh
    xs = [v.co.x for v in singlet_obj.data.vertices]
    half_w = max(0.18, max((abs(v) for v in xs), default=0.2) + 0.01)
    j_height = max(0.32, jersey_top_z - waist_z)
    uv_layer = singlet_obj.data.uv_layers.active or singlet_obj.data.uv_layers.new(name="UVMap")
    for poly in singlet_obj.data.polygons:
        is_front = poly.normal.y < 0.0
        for li in poly.loop_indices:
            co = singlet_obj.data.vertices[singlet_obj.data.loops[li].vertex_index].co
            vv = max(0.01, min(0.99, (co.z - waist_z) / j_height))
            if is_front:
                uu = max(0.01, min(0.49, 0.25 + (co.x / (half_w * 2.0)) * 0.48))
            else:
                uu = max(0.51, min(0.99, 0.75 - (co.x / (half_w * 2.0)) * 0.48))
            uv_layer.data[li].uv = (uu, vv)

    def is_shorts(x, y, z, _n):
        return thigh_mid_z <= z <= waist_z + 0.025 and abs(x) < 0.25 * s_scale

    shorts_obj = extract_shell_from_body(
        body_obj,
        "ShortsMesh",
        is_shorts,
        mat_shorts,
        thickness=0.0065,
        smooth_iters=14,
        drape_top_offset=0.0082,
        drape_bottom_offset=0.0082,
    )

    # AAA anti-poke-through pass: subtly tuck underlying skin strictly covered inside the
    # singlet/shorts so skin NEVER clips through fabric during extreme running/block poses!
    for v in body_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        ax = abs(x)
        in_shorts_core = (thigh_mid_z + 0.025 * s_scale < z < waist_z - 0.012 * s_scale) and ax < 0.23 * s_scale
        in_singlet_core = (
            waist_z + 0.015 * s_scale < z < clavicle_z - 0.095 * s_scale
            and ax < 0.148 * s_scale
        )
        if in_shorts_core or in_singlet_core:
            v.co -= v.normal * (0.012 * s_scale)
    body_obj.data.update()

    def is_hair(x, y, z, _n):
        ax = abs(x)
        if z > eye_z + 0.042 * s_scale and (z > eye_z + 0.058 * s_scale or y > eye_y + 0.052 * s_scale):
            return True
        if z > neck_z + 0.098 * s_scale and y > eye_y + 0.092 * s_scale and ax < 0.072 * s_scale:
            return True
        return False

    eyebrow_objs = build_eyebrows(eye_l, eye_r, mat_hair, s_scale)
    head_p_ref = joints["joint-head"]
    crown_z = body_z_max

    def join_objs(objs, new_name, mat):
        base = objs[0]
        for o in objs[1:]:
            bpy.ops.object.select_all(action="DESELECT")
            base.select_set(True)
            o.select_set(True)
            bpy.context.view_layer.objects.active = base
            bpy.ops.object.join()
        base.name = new_name
        base.data.name = new_name
        base.data.materials.clear()
        base.data.materials.append(mat)
        for poly in base.data.polygons:
            poly.use_smooth = True
        return base

    # 1. Hair_Fade: crisp tapered buzz/fade shell
    hair_fade = extract_shell_from_body(body_obj, "Hair_Fade", is_hair, mat_hair, thickness=0.005, smooth_iters=10)

    # 2. Hair_CurlyTop: sculpted textured afro/sponge-curl crown covering forehead hairline to crown
    curly_base = extract_shell_from_body(body_obj, "Hair_CurlyBase", is_hair, mat_hair, thickness=0.004, smooth_iters=8)
    curl_parts = [curly_base]
    curl_offsets = [
        (0.0, -0.052, 0.008, 0.040), (0.038, -0.046, 0.000, 0.034), (-0.038, -0.046, 0.000, 0.034),
        (0.0, -0.012, 0.014, 0.044), (0.044, -0.012, 0.002, 0.036), (-0.044, -0.012, 0.002, 0.036),
        (0.0, 0.028, 0.008, 0.040), (0.040, 0.026, -0.004, 0.034), (-0.040, 0.026, -0.004, 0.034),
        (0.022, -0.074, -0.006, 0.030), (-0.022, -0.074, -0.006, 0.030),
        (0.058, -0.028, -0.016, 0.028), (-0.058, -0.028, -0.016, 0.028),
        (0.0, -0.080, -0.008, 0.030), (0.028, -0.024, 0.020, 0.034), (-0.028, -0.024, 0.020, 0.034),
    ]
    for ox, oy, oz, rad in curl_offsets:
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=10,
            ring_count=8,
            radius=rad * s_scale,
            location=(head_p_ref.x + ox * s_scale, head_p_ref.y + (oy + 0.008) * s_scale, crown_z - 0.014 * s_scale + oz * s_scale),
        )
        sp = bpy.context.active_object
        sp.scale = (1.05, 1.0, 0.88)
        bpy.ops.object.transform_apply(scale=True)
        curl_parts.append(sp)
    hair_curly = join_objs(curl_parts, "Hair_CurlyTop", mat_hair)

    # 3. Hair_Locs: 14 sculpted tapered athletic locs/twists draped from the upper crown over temples & nape
    locs_base = extract_shell_from_body(body_obj, "Hair_LocsBase", is_hair, mat_hair, thickness=0.004, smooth_iters=8)
    loc_parts = [locs_base]
    for idx in range(14):
        ang = -1.15 + (2.30 * idx) / 13.0
        rad_top = 0.068 * s_scale
        sx = head_p_ref.x + math.sin(ang) * rad_top * 0.96
        sy = head_p_ref.y - 0.032 * s_scale + abs(math.sin(ang)) * 0.038 * s_scale
        sz = crown_z - 0.024 * s_scale - abs(ang) * 0.014 * s_scale
        drop_len = (0.145 + (idx % 3) * 0.022) * s_scale
        spread_x = math.sin(ang) * 0.026 * s_scale
        curve_data = bpy.data.curves.new(f"Loc_{idx}", type="CURVE")
        curve_data.dimensions = "3D"
        curve_data.bevel_depth = 0.0095 * s_scale
        curve_data.bevel_resolution = 3
        spline = curve_data.splines.new("BEZIER")
        spline.bezier_points.add(2)
        p0 = mathutils.Vector((sx, sy, sz))
        p1 = mathutils.Vector((sx + spread_x * 0.72, sy + 0.056 * s_scale, sz - 0.042 * s_scale))
        p2 = mathutils.Vector((sx + spread_x * 1.12, sy + 0.095 * s_scale, sz - drop_len))
        for bp, pt in zip(spline.bezier_points, (p0, p1, p2)):
            bp.co = pt
            bp.handle_left_type = "AUTO"
            bp.handle_right_type = "AUTO"
        c_obj = bpy.data.objects.new(f"LocObj_{idx}", curve_data)
        bpy.context.scene.collection.objects.link(c_obj)
        bpy.ops.object.select_all(action="DESELECT")
        c_obj.select_set(True)
        bpy.context.view_layer.objects.active = c_obj
        bpy.ops.object.convert(target="MESH")
        loc_parts.append(bpy.context.active_object)
    hair_locs = join_objs(loc_parts, "Hair_Locs", mat_hair)

    # 4. Hair_Swept: wavy/swept athletic volume hair with natural silhouette
    swept_base = extract_shell_from_body(body_obj, "Hair_SweptBase", is_hair, mat_hair, thickness=0.006, smooth_iters=10)
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=18,
        ring_count=12,
        radius=0.092 * s_scale,
        location=(head_p_ref.x, head_p_ref.y + 0.010 * s_scale, crown_z - 0.042 * s_scale),
    )
    swept_vol = bpy.context.active_object
    for v in swept_vol.data.vertices:
        # Swept back-up wave silhouette
        if v.co.y < 0.0:
            v.co.z += 0.022 * s_scale * (1.0 - min(1.0, abs(v.co.x) / (0.095 * s_scale)))
        v.co.x *= 0.88
        v.co.y *= 1.18
        v.co.z *= 0.72
        if v.co.z < -0.025 * s_scale:
            v.co.y += 0.018 * s_scale
    swept_vol.data.update()
    swept_vol.rotation_euler = (-0.24, 0.0, 0.08)
    bpy.ops.object.transform_apply(rotation=True)
    hair_swept = join_objs([swept_base, swept_vol], "Hair_Swept", mat_hair)

    # 5. Hair_Ponytail: pulled-back sleek crown + athletic ponytail behind occiput
    pony_base = extract_shell_from_body(body_obj, "Hair_PonyBase", is_hair, mat_hair, thickness=0.0045, smooth_iters=10)
    pony_curve = bpy.data.curves.new("PonyCurve", type="CURVE")
    pony_curve.dimensions = "3D"
    pony_curve.bevel_depth = 0.026 * s_scale
    pony_curve.bevel_resolution = 5
    ps = pony_curve.splines.new("BEZIER")
    ps.bezier_points.add(2)
    pp0 = mathutils.Vector((head_p_ref.x, head_p_ref.y + 0.052 * s_scale, eye_z + 0.058 * s_scale))
    pp1 = mathutils.Vector((head_p_ref.x, head_p_ref.y + 0.125 * s_scale, eye_z + 0.044 * s_scale))
    pp2 = mathutils.Vector((head_p_ref.x, head_p_ref.y + 0.148 * s_scale, eye_z - 0.095 * s_scale))
    radii = (0.72, 1.08, 0.42)
    for bp, pt, rr in zip(ps.bezier_points, (pp0, pp1, pp2), radii):
        bp.co = pt
        bp.radius = rr
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    pony_tail_obj = bpy.data.objects.new("PonyTail", pony_curve)
    bpy.context.scene.collection.objects.link(pony_tail_obj)
    bpy.ops.object.select_all(action="DESELECT")
    pony_tail_obj.select_set(True)
    bpy.context.view_layer.objects.active = pony_tail_obj
    bpy.ops.object.convert(target="MESH")
    hair_ponytail = join_objs([pony_base, bpy.context.active_object], "Hair_Ponytail", mat_hair)

    hair_style_objs = [hair_fade, hair_curly, hair_locs, hair_swept, hair_ponytail]

    # Optional Accessory 1: Athletic sweat headband
    def is_headband(x, y, z, _n):
        return (eye_z + 0.036 * s_scale <= z <= eye_z + 0.064 * s_scale) and (abs(x) < 0.12 * s_scale)

    acc_headband = extract_shell_from_body(
        body_obj, "Acc_Headband", is_headband, mat_headband, thickness=0.006, smooth_iters=8, drape_top_offset=0.009, drape_bottom_offset=0.009
    )

    # Optional Accessory 2: Left arm compression sleeve
    l_sh = joints["joint-l-shoulder"]
    l_el = joints["joint-l-elbow"]
    l_ha = joints["joint-l-hand"]
    sleeve_dir = (l_ha - l_sh).normalized()
    sleeve_len = (l_ha - l_sh).length

    def is_arm_sleeve(x, y, z, _n):
        if x < shoulder_z * 0.0 + abs(l_sh.x) * 0.88:
            return False
        p = mathutils.Vector((x, y, z))
        proj = (p - l_sh).dot(sleeve_dir)
        perp = (p - (l_sh + sleeve_dir * proj)).length
        return (0.22 * sleeve_len <= proj <= 0.88 * sleeve_len) and perp < 0.085 * s_scale

    acc_sleeve = extract_shell_from_body(
        body_obj, "Acc_ArmSleeve", is_arm_sleeve, mat_sleeve, thickness=0.0028, smooth_iters=6, drape_top_offset=0.0024, drape_bottom_offset=0.0024
    )

    # Sculpted 3D Track Spikes on both feet
    left_shoe_objs = build_track_spike("LeftSpike", joints["joint-l-ankle"], joints["joint-l-foot-1"], joints["joint-l-foot-2"], mat_spikes, mat_plate, mat_pins)
    right_shoe_objs = build_track_spike("RightSpike", joints["joint-r-ankle"], joints["joint-r-foot-1"], joints["joint-r-foot-2"], mat_spikes, mat_plate, mat_pins)

    # Prepare eyes
    for eobj in eye_objs:
        eobj.data.materials.clear()
        eobj.data.materials.append(mat_eye)
        eobj.data.materials.append(mat_iris)
        ec = vertex_centroid(eobj)
        min_y = min(v.co.y for v in eobj.data.vertices)
        for poly in eobj.data.polygons:
            poly.use_smooth = True
            if poly.center.y < min_y + 0.0035 and abs(poly.center.x - ec.x) < 0.007 and abs(poly.center.z - ec.z) < 0.007:
                poly.material_index = 1
            else:
                poly.material_index = 0

    # Join everything into AthleteBody while tracking special rigid vertex groups
    head_rigid_ranges = []
    left_foot_ranges = []
    right_foot_ranges = []

    def join_with_range(target, additions, range_list):
        for o in additions:
            start = len(target.data.vertices)
            bpy.ops.object.select_all(action="DESELECT")
            target.select_set(True)
            o.select_set(True)
            bpy.context.view_layer.objects.active = target
            bpy.ops.object.join()
            end = len(target.data.vertices)
            if range_list is not None:
                range_list.append((start, end))

    # Join clothing shells first (they deform smoothly with torso/hips/thighs)
    join_with_range(body_obj, [singlet_obj, shorts_obj], None)
    # Join rigid head attachments (eyes, eyebrows) — hairstyles & accessories export separately!
    join_with_range(body_obj, eye_objs + eyebrow_objs, head_rigid_ranges)
    # Join sculpted left & right track spikes
    join_with_range(body_obj, left_shoe_objs, left_foot_ranges)
    join_with_range(body_obj, right_shoe_objs, right_foot_ranges)
    body_obj.name = "AthleteBody"

    # Build 19-bone Mixamo-named Armature from exact joint centroids
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm_obj = bpy.context.active_object
    arm_obj.name = "AthleteRig"
    arm = arm_obj.data
    arm.edit_bones.remove(arm.edit_bones[0])

    def add_bone(name, head, tail, parent=None):
        b = arm.edit_bones.new(name)
        b.head = head
        b.tail = tail
        b.use_connect = False
        if parent is not None:
            b.parent = parent
        return b

    spine_keys = sorted([k for k in joints if k.startswith("joint-spine-")], key=lambda k: joints[k].z)
    s1, s2, s3 = joints[spine_keys[0]], joints[spine_keys[1]], joints[spine_keys[2]]
    s4 = joints[spine_keys[3]] if len(spine_keys) > 3 else None
    pelvis, neck_p, head_p = joints["joint-pelvis"], joints["joint-neck"], joints["joint-head"]
    head_top = mathutils.Vector((head_p.x, head_p.y, body_z_max))

    b_hips = add_bone("Hips", pelvis, s1)
    b_spine = add_bone("Spine", s1, s2, b_hips)
    b_spine1 = add_bone("Spine1", s2, s3, b_spine)
    if s4 is not None and s3.z < s4.z < neck_p.z:
        b_spine2 = add_bone("Spine2", s3, s4, b_spine1)
        b_neck = add_bone("Neck", s4, head_p, b_spine2)
    else:
        b_spine2 = add_bone("Spine2", s3, neck_p, b_spine1)
        b_neck = add_bone("Neck", neck_p, head_p, b_spine2)
    add_bone("Head", head_p, head_top, b_neck)

    shoulder_x = 0.5 * (abs(joints["joint-l-shoulder"].x) + abs(joints["joint-r-shoulder"].x))
    for side_tag, pfx in [("l", "Left"), ("r", "Right")]:
        clav, sh, el, ha = joints[f"joint-{side_tag}-clavicle"], joints[f"joint-{side_tag}-shoulder"], joints[f"joint-{side_tag}-elbow"], joints[f"joint-{side_tag}-hand"]
        h3, h2 = joints.get(f"joint-{side_tag}-hand-3"), joints.get(f"joint-{side_tag}-hand-2")
        hand_tail = h3 if (h3 and (h3 - ha).length >= 0.03) else (h2 if h2 else ha + (ha - el).normalized() * 0.08)
        b_sh = add_bone(f"{pfx}Shoulder", clav, sh, b_spine2)
        b_arm = add_bone(f"{pfx}Arm", sh, el, b_sh)
        b_fa = add_bone(f"{pfx}ForeArm", el, ha, b_arm)
        add_bone(f"{pfx}Hand", ha, hand_tail, b_fa)

        ul, kn, an = joints[f"joint-{side_tag}-upper-leg"], joints[f"joint-{side_tag}-knee"], joints[f"joint-{side_tag}-ankle"]
        f1, f2 = joints[f"joint-{side_tag}-foot-1"], joints[f"joint-{side_tag}-foot-2"]
        b_ul = add_bone(f"{pfx}UpLeg", ul, kn, b_hips)
        b_lg = add_bone(f"{pfx}Leg", kn, an, b_ul)
        b_ft = add_bone(f"{pfx}Foot", an, f1, b_lg)
        add_bone(f"{pfx}ToeBase", f1, f2, b_ft)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Assign skin weights cleanly (smoother 4-bone blend for elbows, shoulders, knees)
    separate_head_objs = hair_style_objs + [acc_headband]
    all_skinned = [body_obj] + separate_head_objs + [acc_sleeve]
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_skinned:
        o.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_NAME")

    def pt_seg_dist(p, a, b):
        ab = b - a
        l2 = ab.length_squared
        if l2 < 1e-8:
            return (p - a).length
        t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
        return (p - (a + ab * t)).length

    rigid_head = set()
    for a, b in head_rigid_ranges:
        rigid_head.update(range(a, b))
    rigid_lf = set()
    for a, b in left_foot_ranges:
        rigid_lf.update(range(a, b))
    rigid_rf = set()
    for a, b in right_foot_ranges:
        rigid_rf.update(range(a, b))

    bone_segs = []
    for b in arm_obj.data.bones:
        vg = body_obj.vertex_groups.get(b.name) or body_obj.vertex_groups.new(name=b.name)
        bone_segs.append((b.name, vg, b.head_local.copy(), b.tail_local.copy()))

    for v in body_obj.data.vertices:
        idx = v.index
        if idx in rigid_head or idx in rigid_lf or idx in rigid_rf:
            continue
        p = v.co
        scored = []
        for name, vg, a, b in bone_segs:
            if name.startswith("Left") and p.x < -0.02:
                continue
            if name.startswith("Right") and p.x > 0.02:
                continue
            if ("Arm" in name or "Hand" in name) and abs(p.x) < shoulder_x - 0.035:
                continue
            if name in ("Spine", "Spine1", "Spine2") and abs(p.x) > shoulder_x + 0.02:
                continue
            scored.append((pt_seg_dist(p, a, b), vg))
        scored.sort(key=lambda item: item[0])
        top = scored[:4]
        inv = [1.0 / (d * d + 0.0020) for d, _ in top]
        total = sum(inv)
        for (_, vg), w in zip(top, inv):
            vg.add([idx], w / total, "REPLACE")

    if rigid_head:
        body_obj.vertex_groups["Head"].add(list(rigid_head), 1.0, "REPLACE")
    if rigid_lf:
        body_obj.vertex_groups["LeftFoot"].add(list(rigid_lf), 1.0, "REPLACE")
    if rigid_rf:
        body_obj.vertex_groups["RightFoot"].add(list(rigid_rf), 1.0, "REPLACE")

    # Rigidly weight every separate hairstyle & headband to Head bone
    for ho in separate_head_objs:
        if len(ho.data.vertices) > 0:
            vg_h = ho.vertex_groups.get("Head") or ho.vertex_groups.new(name="Head")
            vg_h.add(list(range(len(ho.data.vertices))), 1.0, "REPLACE")

    # Smoothly weight left arm compression sleeve to LeftArm / LeftForeArm
    if len(acc_sleeve.data.vertices) > 0:
        vg_la = acc_sleeve.vertex_groups.get("LeftArm") or acc_sleeve.vertex_groups.new(name="LeftArm")
        vg_lf = acc_sleeve.vertex_groups.get("LeftForeArm") or acc_sleeve.vertex_groups.new(name="LeftForeArm")
        b_la = arm_obj.data.bones["LeftArm"]
        b_lf = arm_obj.data.bones["LeftForeArm"]
        for v in acc_sleeve.data.vertices:
            da = pt_seg_dist(v.co, b_la.head_local, b_la.tail_local)
            df = pt_seg_dist(v.co, b_lf.head_local, b_lf.tail_local)
            wa = 1.0 / (da * da + 0.0018)
            wf = 1.0 / (df * df + 0.0018)
            tot = wa + wf
            vg_la.add([v.index], wa / tot, "REPLACE")
            vg_lf.add([v.index], wf / tot, "REPLACE")

    # Export GLB (keep all 5 hair meshes + 2 accessories for runtime variety!)
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_skinned:
        o.select_set(True)
    arm_obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_skins=True,
    )
    print(f"EXPORTED: {out_path} ({os.path.getsize(out_path) // 1024} KB)")

    # Hide alternate hair/accessories strictly for clean Workbench preview of primary build
    for o in [hair_fade, hair_locs, hair_swept, hair_ponytail, acc_headband, acc_sleeve]:
        o.hide_render = True

    # Workbench front + side preview renders
    try:
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.light = "STUDIO"
        scene.render.resolution_x = 900
        scene.render.resolution_y = 900
        scene.render.image_settings.file_format = "PNG"

        cam_data = bpy.data.cameras.new("PrevCam")
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = 2.15
        cam = bpy.data.objects.new("PrevCam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam

        for loc, suffix in [((0.0, -3.5, 0.94), "front"), ((3.5, 0.0, 0.94), "side")]:
            cam.location = mathutils.Vector(loc)
            cam.rotation_euler = (mathutils.Vector((0.0, 0.0, 0.94)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = os.path.join(SCRIPT_DIR, f"{preview_prefix}_{suffix}.png")
            bpy.ops.render.render(write_still=True)
            print(f"RENDERED: {scene.render.filepath}")
    except Exception as exc:
        print(f"PREVIEW SKIPPED: {exc}")


if __name__ == "__main__":
    main()
