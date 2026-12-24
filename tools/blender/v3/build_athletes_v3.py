"""
NCFA College Track & Field 27 — V3 Hybrid Sculpted Athletic Athlete Pipeline (Fixed).
Fixes verified from initial probe:
  1. Welds supplied GLB UV-seam split islands (`remove_doubles(0.001)`) BEFORE normalizing/extracting
     -> 100% watertight body (0 boundary edges), smooth continuous garments with ZERO panel gaps!
  2. Cuts supplied body at 84.8% height and hm08 head at 83.5% height (4.6cm BELOW chin!)
     and stitches with an angle-sorted monotonic zipper ring -> ZERO twisted neck spikes!
  3. Filters eye_objs STRICTLY to `helper-l-eye` / `helper-r-eye` (no eyelashes bloat!) and measures
     `eye_z` directly from final aligned eyeball mesh centroids -> hairline sits cleanly above brows!
  4. Replaces grape-ball `Hair_Curly` / `Hair_Afro` with sculpted volume + short contour-hugging cards.
  5. Adds `FaceLong` shape key (all non-Basis explicitly reset to value=0.0!).
  6. Exports uncompressed GLB (no Draco), editable .blend, and 4 QA renders to /tmp/v3_*.png!
"""
import bmesh
import json
import math
import os
import sys
import tempfile
import bpy
import mathutils
from mathutils.bvhtree import BVHTree
import numpy as np

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(PROJECT_ROOT, "tools", "blender", "aaa"))
import build_athletes_v2 as v2

V3_ASSETS = os.path.join(PROJECT_ROOT, "tools", "blender", "v3", "assets")
V3_OUT_BLEND = os.path.join(PROJECT_ROOT, "tools", "blender", "v3", "out")
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa")
os.makedirs(V3_OUT_BLEND, exist_ok=True)
os.makedirs(OUT_GLB_DIR, exist_ok=True)

BASE_OBJ = v2.BASE_OBJ
MALE_TARGET = v2.MALE_TARGET


def smooth01(a, b, val):
    t = max(0.0, min(1.0, (val - a) / max(1e-6, b - a)))
    return t * t * (3.0 - 2.0 * t)


def bell(z, center, half_w):
    d = abs(z - center) / max(1e-6, half_w)
    return 0.0 if d >= 1.0 else (0.5 + 0.5 * math.cos(math.pi * d))


def weld_watertight(obj, dist=0.001):
    """Weld UV-seam split vertices into a single manifold watertight shell & fix outward normals."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    before_v = len(bm.verts)
    before_b = sum(1 for e in bm.edges if e.is_boundary)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    after_v = len(bm.verts)
    after_b = sum(1 for e in bm.edges if e.is_boundary)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[v3-weld] {obj.name}: verts {before_v}->{after_v}, boundary_edges {before_b}->{after_b}")


def slice_stats(verts, z_target, half_band=0.018, x_abs_max=None, x_sign=0):
    pts = []
    for co in verts:
        if abs(co.z - z_target) > half_band:
            continue
        if x_abs_max is not None and abs(co.x) > x_abs_max:
            continue
        if x_sign > 0 and co.x < 0:
            continue
        if x_sign < 0 and co.x > 0:
            continue
        pts.append(co)
    if not pts:
        return None
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    cz = sum(p.z for p in pts) / len(pts)
    return {
        "pts": pts,
        "center": mathutils.Vector((cx, cy, cz)),
        "xmin": min(p.x for p in pts),
        "xmax": max(p.x for p in pts),
        "ymin": min(p.y for p in pts),
        "ymax": max(p.y for p in pts),
        "rx": 0.5 * (max(p.x for p in pts) - min(p.x for p in pts)),
        "ry": 0.5 * (max(p.y for p in pts) - min(p.y for p in pts)),
    }


def load_hm08_head_and_joints(target_height, target_path):
    """Import MakeHuman hm08 cleanly; STRICT eyeball filter (zero eyelash helper bloat!)."""
    obj_to_import = BASE_OBJ
    tmp_obj = None
    if target_path and os.path.exists(target_path):
        fd, tmp_obj = tempfile.mkstemp(suffix=".obj", prefix="ncfa_hm08_")
        os.close(fd)
        v2.apply_morph_target(BASE_OBJ, target_path, tmp_obj)
        obj_to_import = tmp_obj

    before = set(bpy.data.objects)
    try:
        try:
            bpy.ops.wm.obj_import(filepath=obj_to_import, use_split_objects=True, use_split_groups=True)
        except TypeError:
            bpy.ops.wm.obj_import(filepath=obj_to_import, use_split_objects=True)
    finally:
        if tmp_obj and os.path.exists(tmp_obj):
            os.remove(tmp_obj)

    added = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    hm_body = None
    eyes = []
    joints = {}
    del_objs = []
    for o in added:
        nm = o.name.lower()
        jn = v2.match_joint_name(nm)
        if jn is not None:
            joints[jn] = v2.vertex_centroid(o)
            del_objs.append(o)
        elif nm == "body" or nm.endswith(".body") or nm.endswith("_body") or (nm.startswith("body") and "helper" not in nm):
            if hm_body is None or len(o.data.vertices) > len(hm_body.data.vertices):
                if hm_body is not None:
                    del_objs.append(hm_body)
                hm_body = o
            else:
                del_objs.append(o)
        elif nm in ("helper-l-eye", "helper-r-eye") or nm.endswith(".helper-l-eye") or nm.endswith(".helper-r-eye"):
            eyes.append(o)
        else:
            del_objs.append(o)

    bpy.ops.object.select_all(action="DESELECT")
    for o in del_objs:
        o.select_set(True)
    if del_objs:
        bpy.ops.object.delete()

    for o in [hm_body] + eyes:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    zs = [v.co.z for v in hm_body.data.vertices]
    z_min, z_max = min(zs), max(zs)
    sf = target_height / (z_max - z_min)
    pelvis_raw = joints["joint-pelvis"]
    tx, ty, tz = -pelvis_raw.x, -pelvis_raw.y, -z_min

    def xf(vec):
        return mathutils.Vector(((vec.x + tx) * sf, (vec.y + ty) * sf, (vec.z + tz) * sf))

    for o in [hm_body] + eyes:
        for v in o.data.vertices:
            v.co = xf(v.co)
        o.data.update()
    j_norm = {k: xf(v) for k, v in joints.items()}
    print(f"[v3-hm08] Loaded body ({len(hm_body.data.vertices)} verts) and {len(eyes)} eyeball meshes: {[e.name for e in eyes]}")
    return hm_body, eyes, j_norm


def crop_mesh_by_z(obj, z_cut, keep_above=True):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for v in bm.verts:
        if keep_above:
            if v.co.z < z_cut:
                to_del.append(v)
        else:
            if v.co.z > z_cut and abs(v.co.x) < 0.14:
                to_del.append(v)
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def extract_boundary_loop_verts(obj, z_target, half_band=0.055):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.edges.ensure_lookup_table()
    bverts = set()
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                if abs(v.co.z - z_target) < half_band and abs(v.co.x) < 0.12:
                    bverts.add(v.co.copy().freeze())
    bm.free()
    return list(bverts)


def angle_sorted_neck_stitch(body_obj, z_split_mid, s_scale):
    """
    Twist-free monotonic angular zipper stitch between lower body neck ring
    and upper hm08 neck ring — completely replaces twisting `bridge_loops`!
    """
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    # Collect open boundary vertices separated cleanly into lower (body) vs upper (head) rings
    bverts = set()
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                if abs(v.co.z - z_split_mid) < 0.085 * s_scale and abs(v.co.x) < 0.12 * s_scale:
                    bverts.add(v)

    if len(bverts) < 12:
        bm.free()
        return

    # Find connected boundary components -> expect 2 loops (lower body & upper head)
    adj = {v: [] for v in bverts}
    for e in bm.edges:
        if e.is_boundary and e.verts[0] in bverts and e.verts[1] in bverts:
            adj[e.verts[0]].append(e.verts[1])
            adj[e.verts[1]].append(e.verts[0])

    comps = []
    seen = set()
    for v in bverts:
        if v in seen:
            continue
        stack = [v]
        comp = []
        seen.add(v)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for nb in adj[cur]:
                if nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        if len(comp) >= 6:
            comps.append(comp)

    if len(comps) < 2:
        print(f"[v3-neck] Expected >=2 neck loops, found {len(comps)}")
        bm.free()
        return

    comps.sort(key=lambda c: sum(v.co.z for v in c) / len(c))
    loop_lo = comps[0]
    loop_hi = comps[-1]

    c_lo = sum((v.co for v in loop_lo), mathutils.Vector()) / len(loop_lo)
    c_hi = sum((v.co for v in loop_hi), mathutils.Vector()) / len(loop_hi)
    cx = 0.5 * (c_lo.x + c_hi.x)
    cy = 0.5 * (c_lo.y + c_hi.y)

    def sort_by_angle(loop):
        items = []
        for v in loop:
            ang = math.atan2(v.co.y - cy, v.co.x - cx)
            if ang < 0:
                ang += 2.0 * math.pi
            items.append((ang, v))
        items.sort(key=lambda it: it[0])
        return items

    a_lo = sort_by_angle(loop_lo)
    a_hi = sort_by_angle(loop_hi)
    n_lo = len(a_lo)
    n_hi = len(a_hi)

    # Rotate hi start to minimize angular delta with lo[0]
    ang0 = a_lo[0][0]
    best_j = min(range(n_hi), key=lambda j: abs((a_hi[j][0] - ang0 + math.pi) % (2 * math.pi) - math.pi))
    a_hi = a_hi[best_j:] + a_hi[:best_j]

    # Build monotonic unwrapped angle arrays in [0, 2pi]
    u_lo = [((a_lo[i][0] - a_lo[0][0]) % (2 * math.pi)) for i in range(n_lo)]
    u_hi = [((a_hi[j][0] - a_hi[0][0]) % (2 * math.pi)) for j in range(n_hi)]
    u_lo.append(2.0 * math.pi)
    u_hi.append(2.0 * math.pi)

    i, j = 0, 0
    created_faces = []
    while i < n_lo or j < n_hi:
        v_lo_cur = a_lo[i % n_lo][1]
        v_hi_cur = a_hi[j % n_hi][1]
        if i == n_lo:
            advance_hi = True
        elif j == n_hi:
            advance_hi = False
        else:
            advance_hi = u_hi[j + 1] < u_lo[i + 1]

        if advance_hi:
            v_hi_nxt = a_hi[(j + 1) % n_hi][1]
            tri = (v_lo_cur, v_hi_cur, v_hi_nxt)
            j += 1
        else:
            v_lo_nxt = a_lo[(i + 1) % n_lo][1]
            tri = (v_lo_cur, v_hi_cur, v_lo_nxt)
            i += 1
        try:
            f = bm.faces.new(tri)
            f.smooth = True
            created_faces.append(f)
        except ValueError:
            pass

    # Smooth ONLY the stitched seam rings (6 gentle passes) for an invisible neck transition!
    seam_verts = set(loop_lo) | set(loop_hi)
    ring1 = set(seam_verts)
    for v in seam_verts:
        for e in v.link_edges:
            ring1.add(e.other_vert(v))
    for _ in range(6):
        updates = {}
        for v in ring1:
            nbrs = [e.other_vert(v).co for e in v.link_edges]
            if len(nbrs) >= 2:
                avg = sum(nbrs, mathutils.Vector()) / len(nbrs)
                updates[v] = v.co.lerp(avg, 0.42 if v in seam_verts else 0.22)
        for v, p in updates.items():
            v.co = p

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(body_obj.data)
    bm.free()
    body_obj.data.update()
    print(f"[v3-neck] Stitched collar cleanly: lo={n_lo}, hi={n_hi}, tris={len(created_faces)}")


def build_v3_athlete(gender, target_path, tex_paths):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0

    is_male = gender == "male"
    target_height = 1.86 if is_male else 1.74
    s_scale = target_height / 1.83

    # 1. Load user-supplied sculpted athletic body GLB & WELD WATERTIGHT FIRST!
    src_glb = os.path.join(V3_ASSETS, f"athletic-{gender}-base-mesh.glb")
    bpy.ops.import_scene.gltf(filepath=src_glb)
    body_obj = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
    body_obj.name = "AthleteBody"
    body_obj.data.name = "AthleteBody"
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    weld_watertight(body_obj, dist=0.001)

    # Normalize supplied body: exact target_height, soles at z=0, centered X/Y
    raw_vs = [v.co for v in body_obj.data.vertices]
    zmin = min(v.z for v in raw_vs)
    zmax = max(v.z for v in raw_vs)
    sf_b = target_height / (zmax - zmin)
    cx_b = 0.5 * (min(v.x for v in raw_vs) + max(v.x for v in raw_vs))
    cy_b = sum(v.y for v in raw_vs if abs(v.x) < 0.14) / max(1, sum(1 for v in raw_vs if abs(v.x) < 0.14))
    for v in body_obj.data.vertices:
        v.co = mathutils.Vector(((v.co.x - cx_b) * sf_b, (v.co.y - cy_b) * sf_b, (v.co.z - zmin) * sf_b))
    body_obj.data.update()

    # 2. Load detailed hm08 head + strict eyeballs ONLY (no eyelashes!)
    hm_body, eye_objs, hm_joints = load_hm08_head_and_joints(target_height, target_path)

    # 3. Cut BELOW the chin: body at 84.8%, hm08 head at 83.5% (~4.6cm below chin!)
    z_body_cut = target_height * 0.848
    z_head_cut = target_height * 0.835
    crop_mesh_by_z(body_obj, z_body_cut, keep_above=False)
    crop_mesh_by_z(hm_body, z_head_cut, keep_above=True)

    # Align hm08 head ring precisely onto supplied body's neck boundary ring!
    b_ring = extract_boundary_loop_verts(body_obj, z_body_cut, 0.045 * s_scale)
    h_ring = extract_boundary_loop_verts(hm_body, z_head_cut, 0.045 * s_scale)
    if b_ring and h_ring:
        bc = sum(b_ring, mathutils.Vector()) / len(b_ring)
        hc = sum(h_ring, mathutils.Vector()) / len(h_ring)
        b_rx = 0.5 * (max(p.x for p in b_ring) - min(p.x for p in b_ring))
        h_rx = 0.5 * (max(p.x for p in h_ring) - min(p.x for p in h_ring))
        b_ry = 0.5 * (max(p.y for p in b_ring) - min(p.y for p in b_ring))
        h_ry = 0.5 * (max(p.y for p in h_ring) - min(p.y for p in h_ring))
        head_s = max(0.92, min(1.12, 0.5 * (b_rx / max(0.03, h_rx) + b_ry / max(0.03, h_ry))))
        # Place hm08 bottom ring 1.0cm above body top ring for crisp tapered collar stitch
        target_hc = mathutils.Vector((bc.x, bc.y, max(p.z for p in b_ring) + 0.008 * s_scale))
        for o in [hm_body] + eye_objs:
            for v in o.data.vertices:
                rel = v.co - hc
                v.co = target_hc + rel * head_s
            o.data.update()
        print(f"[v3-align] {gender}: head_scale={head_s:.3f}, b_ring={len(b_ring)}, h_ring={len(h_ring)}")

    body_obj.data.materials.clear()
    hm_body.data.materials.clear()
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    hm_body.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.join()
    angle_sorted_neck_stitch(body_obj, z_body_cut + 0.005 * s_scale, s_scale)

    # Re-zero feet soles to z=0.0
    z_min_fin = min(v.co.z for v in body_obj.data.vertices)
    if abs(z_min_fin) > 1e-4:
        for o in [body_obj] + eye_objs:
            for v in o.data.vertices:
                v.co.z -= z_min_fin
            o.data.update()
    crown_z = max(v.co.z for v in body_obj.data.vertices)

    # Measure TRUE eyeball centers AFTER final alignment!
    eye_cs = sorted([v2.vertex_centroid(eo) for eo in eye_objs], key=lambda p: p.x, reverse=True)
    eye_l = eye_cs[0] if len(eye_cs) >= 1 else mathutils.Vector((0.032, -0.13, crown_z - 0.13))
    eye_r = eye_cs[1] if len(eye_cs) >= 2 else mathutils.Vector((-0.032, -0.13, crown_z - 0.13))
    eye_z = 0.5 * (eye_l.z + eye_r.z)
    eye_y = 0.5 * (eye_l.y + eye_r.y)
    print(f"[v3-eyes] {gender}: crown_z={crown_z:.3f}, eye_L=({eye_l.x:.3f},{eye_l.y:.3f},{eye_l.z:.3f}), eye_R=({eye_r.x:.3f},{eye_r.y:.3f},{eye_r.z:.3f})")

    # Ankle & heel tuck so ZERO foot skin pokes through white spike heel collar!
    all_vs = [v.co for v in body_obj.data.vertices]
    ank_l_band = slice_stats(all_vs, 0.085 * s_scale, 0.025 * s_scale, x_sign=1)
    ank_r_band = slice_stats(all_vs, 0.085 * s_scale, 0.025 * s_scale, x_sign=-1)
    ank_l = ank_l_band["center"] if ank_l_band else mathutils.Vector((0.09, 0.0, 0.085 * s_scale))
    ank_r = ank_r_band["center"] if ank_r_band else mathutils.Vector((-0.09, 0.0, 0.085 * s_scale))
    # Aggressive bare-foot tuck strictly INSIDE the spike shoe last (0.100m width) so ZERO skin pokes through ANY spike!
    for v in body_obj.data.vertices:
        z, x, y = v.co.z, v.co.x, v.co.y
        ank = ank_l if x >= 0 else ank_r
        if z < 0.088 * s_scale:
            tuck = smooth01(0.088 * s_scale, 0.045 * s_scale, z)
            v.co.x = ank.x + (x - ank.x) * (1.0 - 0.56 * tuck)
            v.co.y = ank.y + (y - ank.y) * (1.0 - 0.48 * tuck) - 0.012 * s_scale * tuck
            v.co.z = max(0.040 * s_scale, z)
    body_obj.data.update()

    bm_bvh = bmesh.new()
    bm_bvh.from_mesh(body_obj.data)
    bvh_body = BVHTree.FromBMesh(bm_bvh)
    bm_bvh.free()

    neck_z = z_body_cut
    shoulder_z = target_height * 0.806
    clavicle_z = target_height * 0.822
    hip_z = target_height * 0.518
    upperleg_z = target_height * 0.500
    knee_z = target_height * 0.278

    head_verts = [v.co for v in body_obj.data.vertices if v.co.z > eye_z - 0.015 * s_scale]
    skull_y_min = min(p.y for p in head_verts)
    skull_y_max = max(p.y for p in head_verts)
    skull_x_abs = max(abs(p.x) for p in head_verts if p.z > eye_z + 0.015 * s_scale)
    skull_c = mathutils.Vector((0.0, 0.5 * (skull_y_min + skull_y_max), crown_z - 0.092 * s_scale))
    skull_rx = max(0.078 * s_scale, skull_x_abs * 0.96)
    skull_ry = max(0.098 * s_scale, 0.5 * (skull_y_max - skull_y_min) * 0.96)
    skull_rz = 0.098 * s_scale

    # PBR materials
    mat_skin = v2.make_mat("Skin", (0.58, 0.39, 0.27), roughness=0.58, coat=0.02,
                           albedo_path=tex_paths["skin_a"], normal_path=tex_paths["skin_n"],
                           rough_path=tex_paths["skin_r"], normal_strength=0.14, uv_scale=1.0)
    mat_singlet = v2.make_mat("Singlet", (0.09, 0.24, 0.56), roughness=0.68,
                              normal_path=tex_paths["app_n"], rough_path=tex_paths["app_r"], normal_strength=0.28, uv_scale=4.5)
    mat_shorts = v2.make_mat("Shorts", (0.05, 0.07, 0.14), roughness=0.64,
                             normal_path=tex_paths["app_n"], rough_path=tex_paths["app_r"], normal_strength=0.26, uv_scale=5.0)
    mat_bib = v2.make_mat("RaceBib", (0.96, 0.96, 0.94), roughness=0.72)
    mat_hip = v2.make_mat("HipNumber", (0.96, 0.96, 0.94), roughness=0.55)
    mat_hair = v2.make_mat("HairVolume", (0.045, 0.032, 0.022), roughness=0.52,
                           normal_path=tex_paths["hair_n"], rough_path=tex_paths["hair_r"], normal_strength=0.22, uv_scale=2.5)
    mat_hair_cards = v2.make_mat("HairCards", (0.045, 0.032, 0.022), roughness=0.46,
                                 albedo_path=tex_paths["hair_cards_rgba"], normal_path=tex_paths["hair_cards_n"], normal_strength=0.35, uv_scale=1.0)
    nt_hc = mat_hair_cards.node_tree
    bsdf_hc = next(n for n in nt_hc.nodes if n.type == "BSDF_PRINCIPLED")
    tex_hc = next((n for n in nt_hc.nodes if n.type == "TEX_IMAGE" and n.image and "hair_cards_rgba" in n.image.name), None)
    if tex_hc is not None:
        nt_hc.links.new(tex_hc.outputs["Alpha"], bsdf_hc.inputs["Alpha"])
    mat_headband = v2.make_mat("Headband", (0.95, 0.80, 0.12), roughness=0.78,
                               normal_path=tex_paths["app_n"], rough_path=tex_paths["app_r"], normal_strength=0.26, uv_scale=5.0)
    mat_sleeve = v2.make_mat("ArmSleeve", (0.08, 0.12, 0.20), roughness=0.62,
                             normal_path=tex_paths["app_n"], rough_path=tex_paths["app_r"], normal_strength=0.26, uv_scale=5.0)
    mat_eye = v2.make_mat("Eye", (0.95, 0.95, 0.95), roughness=0.06, coat=0.95, albedo_path=tex_paths["eye_a"], uv_scale=1.0)

    body_obj.data.materials.clear()
    body_obj.data.materials.append(mat_skin)
    for eo in eye_objs:
        eo.data.materials.clear()
        eo.data.materials.append(mat_eye)

    # Zero-clip tailored athletic apparel from WATERTIGHT V3 body!
    waist_z = hip_z + (0.068 if is_male else 0.060) * s_scale
    singlet_bot_z = waist_z - 0.056 * s_scale
    crop_bot_z = waist_z + 0.140 * s_scale
    shorts_top_z = waist_z + 0.025 * s_scale
    shorts_bot_z = knee_z + 0.54 * (upperleg_z - knee_z)
    tights_bot_z = knee_z + 0.24 * (upperleg_z - knee_z)
    jersey_top_z = shoulder_z + 0.062 * s_scale

    def is_top_core(x, y, z, _n, bot_z):
        ax = abs(x)
        if not (bot_z <= z <= jersey_top_z and ax < 0.172 * s_scale):
            return False
        # Cleanly exclude upper-arm / armpit zone so zero side-wing flaps protrude!
        if z > shoulder_z - 0.16 * s_scale and ax > 0.132 * s_scale:
            return False
        if z > shoulder_z - 0.085 * s_scale and ax > 0.145 * s_scale:
            return False
        if y > 0.015 and z > clavicle_z - 0.13 * s_scale and ax > 0.095 * s_scale and z < shoulder_z - 0.02 * s_scale:
            return False
        if z > clavicle_z + 0.03 * s_scale and not (0.058 * s_scale <= ax <= 0.132 * s_scale):
            return False
        if z > clavicle_z - 0.068 * s_scale and ax < 0.058 * s_scale:
            return False
        return True

    singlet_obj = v2.extract_shell(
        body_obj, "SingletMesh", lambda x, y, z, n: is_top_core(x, y, z, n, singlet_bot_z), mat_singlet,
        thickness=0.0010, smooth_iters=14,
        drape_top_z=jersey_top_z, drape_bottom_z=singlet_bot_z,
        drape_top_offset=0.0096, drape_bottom_offset=0.0155, flatten_bottom_z=singlet_bot_z,
    )
    v2.assign_planar_shirt_uvs(singlet_obj, singlet_bot_z, jersey_top_z)

    crop_obj = v2.extract_shell(
        body_obj, "CropTopMesh", lambda x, y, z, n: is_top_core(x, y, z, n, crop_bot_z), mat_singlet,
        thickness=0.0010, smooth_iters=14,
        drape_top_z=jersey_top_z, drape_bottom_z=crop_bot_z,
        drape_top_offset=0.0096, drape_bottom_offset=0.0110, flatten_bottom_z=crop_bot_z,
    )
    v2.assign_planar_shirt_uvs(crop_obj, crop_bot_z, jersey_top_z)

    shorts_obj = v2.extract_shell(
        body_obj, "ShortsMesh", lambda x, y, z, _n: shorts_bot_z <= z <= shorts_top_z and abs(x) < 0.25 * s_scale, mat_shorts,
        thickness=0.0010, smooth_iters=12,
        drape_top_z=shorts_top_z, drape_bottom_z=shorts_bot_z,
        drape_top_offset=0.0115, drape_bottom_offset=0.0145,
        flatten_bottom_z=shorts_bot_z, flatten_top_z=shorts_top_z,
    )
    v2.ensure_cylindrical_uvs(shorts_obj, "Z")

    tights_obj = v2.extract_shell(
        body_obj, "HalfTightsMesh", lambda x, y, z, _n: tights_bot_z <= z <= shorts_top_z and abs(x) < 0.25 * s_scale, mat_shorts,
        thickness=0.0010, smooth_iters=12,
        drape_top_z=shorts_top_z, drape_bottom_z=tights_bot_z,
        drape_top_offset=0.0135, drape_bottom_offset=0.0132,
        flatten_bottom_z=tights_bot_z, flatten_top_z=shorts_top_z,
    )
    v2.ensure_cylindrical_uvs(tights_obj, "Z")

    # Project bibs cleanly onto singlet (higher on sternum for female CropTopMesh!)
    bm_sg = bmesh.new(); bm_sg.from_mesh(singlet_obj.data); bvh_singlet = BVHTree.FromBMesh(bm_sg); bm_sg.free()
    bm_sh = bmesh.new(); bm_sh.from_mesh(shorts_obj.data); bvh_shorts = BVHTree.FromBMesh(bm_sh); bm_sh.free()
    bib_z = waist_z + (0.215 if is_male else 0.265) * s_scale
    front_bib = v2.make_projected_patch(
        "FrontBibMesh", 0.156 * s_scale, 0.102 * s_scale,
        mathutils.Vector((0.0, -0.14 * s_scale, bib_z)), bvh_singlet, mathutils.Vector((0.0, -1.0, 0.0)), 0.0082, mat_bib
    )
    rear_bib = v2.make_projected_patch(
        "RearBibMesh", 0.156 * s_scale, 0.102 * s_scale,
        mathutils.Vector((0.0, 0.14 * s_scale, bib_z - 0.01 * s_scale)), bvh_singlet, mathutils.Vector((0.0, 1.0, 0.0)), 0.0075, mat_bib
    )
    hip_x_max = max((v.co.x for v in shorts_obj.data.vertices if abs(v.co.z - (hip_z - 0.02 * s_scale)) < 0.03), default=0.18)
    hip_num = v2.make_projected_patch(
        "HipNumMesh", 0.070 * s_scale, 0.090 * s_scale,
        mathutils.Vector((hip_x_max, 0.0, hip_z - 0.020 * s_scale)), bvh_shorts, mathutils.Vector((1.0, 0.0, 0.0)), 0.0068, mat_hip, rot_z=-math.pi / 2
    )

    # Smooth cosine-feathered body tuck underneath covered torso/thigh zones (ZERO hard hem ridge!)
    for v in body_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        ax = abs(x)
        t_bot = smooth01(tights_bot_z + 0.004 * s_scale, tights_bot_z + 0.055 * s_scale, z)
        t_top = 1.0 - smooth01(shorts_top_z - 0.045 * s_scale, shorts_top_z - 0.004 * s_scale, z)
        w_tights = t_bot * t_top * (1.0 - smooth01(0.20 * s_scale, 0.245 * s_scale, ax))
        s_bot = smooth01(crop_bot_z + 0.004 * s_scale, crop_bot_z + 0.045 * s_scale, z)
        s_top = 1.0 - smooth01(clavicle_z - 0.085 * s_scale, clavicle_z - 0.042 * s_scale, z)
        w_top = s_bot * s_top * (1.0 - smooth01(0.135 * s_scale, 0.175 * s_scale, ax))
        w = max(w_tights, w_top)
        if w > 0.001:
            v.co -= v.normal * (0.0108 * s_scale * w)
    body_obj.data.update()

    # Zero-scalp natural hair system (using TRUE measured eye_z & eye_y!)
    def is_hair_full(x, y, z, _n):
        ax = abs(x)
        if ax > 0.068 * s_scale and (eye_y + 0.06 * s_scale) < y < (eye_y + 0.13 * s_scale) and z < eye_z + 0.026 * s_scale:
            return False
        forehead_line = eye_z + (0.044 - 0.008 * smooth01(0.032 * s_scale, 0.068 * s_scale, ax)) * s_scale
        if y < eye_y + 0.04 * s_scale:
            return z >= forehead_line
        if y <= eye_y + 0.095 * s_scale:
            temple_line = eye_z + 0.018 * s_scale - 0.024 * s_scale * smooth01(0.052 * s_scale, 0.072 * s_scale, ax)
            return z >= temple_line
        return z >= neck_z + 0.088 * s_scale

    def build_hair_vol(name, base_thick=0.008, crown_thick=0.026, freq=38.0, bump_amp=0.0045, fade_sides=False, style_tag="full"):
        def disp_fn(co, _nrm, _off):
            edge_z = eye_z + 0.042 * s_scale if co.y < eye_y + 0.04 * s_scale else (neck_z + 0.082 * s_scale if co.y > eye_y + 0.095 * s_scale else eye_z + 0.006 * s_scale)
            edge_fade = smooth01(0.0, 0.028 * s_scale, max(0.0, co.z - edge_z))
            top_w = smooth01(eye_z + 0.036 * s_scale, crown_z - 0.018 * s_scale, co.z)
            if fade_sides:
                side_keep = smooth01(eye_z + 0.044 * s_scale, eye_z + 0.092 * s_scale, co.z)
                thick = base_thick * (0.42 + 0.58 * edge_fade) + (crown_thick - base_thick) * side_keep
            else:
                thick = base_thick * (0.48 + 0.52 * edge_fade) + (crown_thick - base_thick) * top_w
            if style_tag == "cornrow":
                relief = (abs(math.sin(co.x * 165.0)) ** 0.72) * 0.0085 * s_scale * (0.35 + 0.65 * edge_fade)
            elif style_tag == "afro":
                c1 = math.sin(co.x * 115.0 + co.y * 98.0) * math.cos(co.z * 110.0)
                c2 = math.sin(co.x * 210.0 - co.z * 195.0) * 0.48
                relief = (c1 + c2) * bump_amp * s_scale * (0.35 + 0.65 * edge_fade)
            elif style_tag == "sleek":
                relief = math.sin(co.x * 130.0) * bump_amp * 0.55 * s_scale * (0.3 + 0.7 * edge_fade)
            else:
                c1 = math.sin(co.x * freq + co.z * (freq * 0.6)) * math.cos(co.y * (freq * 0.85))
                c2 = math.sin(co.x * freq * 1.9 - co.y * freq * 1.5) * 0.4
                relief = (c1 + c2) * bump_amp * s_scale * (0.35 + 0.65 * edge_fade)
            return max(0.0024 * s_scale, thick * s_scale + relief)

        vol = v2.extract_shell(body_obj, name, is_hair_full, mat_hair, thickness=0.0014, smooth_iters=6, interior_smooth_iters=2, extra_fn=disp_fn)
        v2.ensure_cylindrical_uvs(vol, axis="Z")
        return vol

    def project_onto_scalp(theta, phi):
        d = mathutils.Vector((
            math.sin(theta) * math.cos(phi) * skull_rx,
            -math.cos(theta) * math.cos(phi) * skull_ry,
            math.sin(phi) * skull_rz,
        ))
        probe = skull_c + d * 1.45
        loc, nrm, _, _ = bvh_body.ray_cast(probe, -d.normalized(), 0.25)
        if loc is None:
            loc, nrm, _, _ = bvh_body.find_nearest(skull_c + d)
        if nrm is not None and nrm.dot(d) < 0:
            nrm = -nrm
        return loc, (nrm.normalized() if nrm is not None else d.normalized())

    hrng = np.random.default_rng(7170 if is_male else 9190)

    def make_cards(name, count, phi_min, phi_max, theta_span, len_min, len_max, w_min, w_max, lift=0.35, fringe=0.45, droop=0.42):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for _ in range(count):
            th = float(hrng.uniform(-theta_span, theta_span))
            ph = float(hrng.uniform(phi_min, phi_max))
            p0, nrm = project_onto_scalp(th, ph)
            if p0 is None or p0.z < eye_z + 0.044 * s_scale and p0.y < eye_y + 0.04 * s_scale:
                continue
            p0 = p0 + nrm * (0.014 * s_scale)
            ln = float(hrng.uniform(len_min, len_max)) * s_scale
            hw = float(hrng.uniform(w_min, w_max)) * s_scale
            flow = mathutils.Vector((math.sin(th) * 0.45, -fringe * math.cos(th) if abs(th) < 1.35 else 0.40, -droop))
            dv = (nrm * lift + flow).normalized()
            side = nrm.cross(dv)
            if side.length < 1e-4:
                side = mathutils.Vector((1, 0, 0))
            side.normalize()
            pts = [
                p0,
                p0 + (nrm * 0.55 + dv * 0.45).normalized() * (ln * 0.34),
                p0 + dv * (ln * 0.70) + mathutils.Vector((0, 0, -droop * ln * 0.35)),
                p0 + dv * ln + mathutils.Vector((0, 0, -droop * ln * 0.65)),
            ]
            widths = [hw * 0.92, hw * 1.10, hw * 0.86, hw * 0.42]
            rings = []
            for si, (pt, w) in enumerate(zip(pts, widths)):
                vl = bm.verts.new(pt - side * w)
                vc = bm.verts.new(pt + nrm * (w * 0.22))
                vr = bm.verts.new(pt + side * w)
                rings.append((vl, vc, vr, si / 3.0))
            for si in range(3):
                l0, c0, r0, v0 = rings[si]
                l1, c1, r1, v1 = rings[si + 1]
                for qv, u0, u1 in [((l0, c0, c1, l1), 0.0, 0.5), ((c0, r0, r1, c1), 0.5, 1.0)]:
                    try:
                        f = bm.faces.new(qv)
                        f.smooth = True
                        for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                            lp[uv_layer].uv = uv
                    except ValueError:
                        pass
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.data.materials.append(mat_hair_cards)
        return obj

    def join_parts(parts, new_name):
        base = parts[0]
        if len(parts) > 1:
            bpy.ops.object.select_all(action="DESELECT")
            for o in parts:
                o.select_set(True)
            bpy.context.view_layer.objects.active = base
            bpy.ops.object.join()
        base.name = new_name
        base.data.name = new_name
        return base

    def make_tubes(name, paths, rads):
        cd = bpy.data.curves.new(name + "_Crv", type="CURVE")
        cd.dimensions = "3D"; cd.resolution_u = 4; cd.bevel_depth = 1.0; cd.bevel_resolution = 2; cd.use_fill_caps = True
        for pts, rs in zip(paths, rads):
            sp = cd.splines.new("POLY")
            sp.points.add(len(pts) - 1)
            for idx, (pt, rm) in enumerate(zip(pts, rs)):
                sp.points[idx].co = (pt.x, pt.y, pt.z, 1.0)
                sp.points[idx].radius = rm
        o = bpy.data.objects.new(name, cd)
        bpy.context.scene.collection.objects.link(o)
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target="MESH")
        mo = bpy.context.active_object
        v2.ensure_cylindrical_uvs(mo, "Z")
        mo.data.materials.append(mat_hair)
        for p in mo.data.polygons:
            p.use_smooth = True
        return mo

    hair_buzz = build_hair_vol("Hair_Buzz", 0.0040, 0.0062, 140.0, 0.0012, fade_sides=True)
    hair_fade = join_parts([build_hair_vol("Hair_FadeVol", 0.0034, 0.024, 95.0, 0.0042, fade_sides=True),
                            make_cards("Hair_FadeC", 115, 0.72, 1.54, 3.14, 0.016, 0.028, 0.018, 0.026, 0.30, 0.35, 0.38)], "Hair_Fade")
    hair_short_crop = join_parts([build_hair_vol("Hair_SCVol", 0.010, 0.028, 70.0, 0.0045),
                                  make_cards("Hair_SCC", 130, 0.35, 1.54, 3.14, 0.020, 0.034, 0.018, 0.028, 0.26, 0.55, 0.44)], "Hair_ShortCrop")
    # Natural soft contour-hugging Hair_Curly & Hair_Afro (NO grape balls, NO sharp spikes!)
    hair_curly = join_parts([build_hair_vol("Hair_CurlyVol", 0.011, 0.026, 92.0, 0.0085, style_tag="afro"),
                             make_cards("Hair_CurlyC", 185, 0.38, 1.56, 3.14, 0.018, 0.030, 0.018, 0.026, 0.24, 0.45, 0.52)], "Hair_Curly")
    hair_afro = join_parts([build_hair_vol("Hair_AfroVol", 0.022, 0.046, 108.0, 0.011, style_tag="afro"),
                            make_cards("Hair_AfroC", 185, 0.30, 1.56, 3.14, 0.018, 0.028, 0.022, 0.032, 0.32, 0.24, 0.38)], "Hair_Afro")

    b_paths, b_rads = [], []
    for i in range(16):
        th_f = -1.18 + (i / 15.0) * 2.36
        pts, rs = [], []
        for si in range(9):
            if si < 5:
                ph = 0.26 + (si / 4.0) * 1.24; th = th_f
            else:
                ph = 1.50 - ((si - 4) / 4.0) * 0.96; th = math.pi - th_f * 0.52
            p, n = project_onto_scalp(th, ph)
            pts.append(p + n * (0.0075 * s_scale))
            rs.append((0.0078 + 0.0014 * (si % 2)) * s_scale * (0.28 + 0.72 * min(1.0, si / 2.0)))
        tr = pts[-1]
        for ti in range(1, 5):
            pts.append(tr + mathutils.Vector((th_f * 0.014 * ti, 0.020 * ti, -0.056 * ti)) * s_scale)
            rs.append(0.0068 * (1.0 - 0.10 * ti) * s_scale)
        b_paths.append(pts); b_rads.append(rs)
    hair_braids = join_parts([build_hair_vol("Hair_BVol", 0.005, 0.011, 100.0, 0.003, style_tag="cornrow"), make_tubes("Hair_BTubes", b_paths, b_rads)], "Hair_Braids")

    l_paths, l_rads = [], []
    for i in range(28):
        th = float(hrng.uniform(-3.0, 3.0))
        ph = float(hrng.uniform(0.38, 1.48))
        p0, n0 = project_onto_scalp(th, ph)
        pts = [p0 + n0 * (0.008 * s_scale)]
        rs = [0.009 * s_scale]
        cur = pts[0]
        for ti in range(1, 6):
            cur = cur + (n0 * 0.25 + mathutils.Vector((math.sin(th) * 0.4, 0.35, -0.82))).normalized() * (0.036 * s_scale)
            pts.append(cur)
            rs.append(0.0088 * (1.0 - 0.05 * ti) * s_scale)
        l_paths.append(pts); l_rads.append(rs)
    hair_locs = join_parts([build_hair_vol("Hair_LVol", 0.007, 0.016, 85.0, 0.004, style_tag="afro"), make_tubes("Hair_LTubes", l_paths, l_rads)], "Hair_Locs")

    p_base, n_base = project_onto_scalp(math.pi, 0.56)
    pt_paths, pt_rads = [], []
    for i in range(14):
        ang = (i / 14.0) * math.pi * 2.0
        off = mathutils.Vector((math.cos(ang) * 0.016, 0.0, math.sin(ang) * 0.016)) * s_scale
        pts = [p_base + n_base * (0.012 * s_scale) + off * 0.4]
        rs = [0.011 * s_scale]
        for ti in range(1, 6):
            pts.append(p_base + mathutils.Vector((off.x * (1.0 + 0.35 * ti), 0.030 * ti + 0.018 * (ti ** 1.3), -0.050 * ti)) * s_scale)
            rs.append(0.0115 * (1.0 - 0.14 * ti) * s_scale)
        pt_paths.append(pts); pt_rads.append(rs)
    hair_ponytail = join_parts([build_hair_vol("Hair_PVol", 0.007, 0.014, 120.0, 0.0025, style_tag="sleek"), make_tubes("Hair_PTubes", pt_paths, pt_rads)], "Hair_Ponytail")

    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.048 * s_scale, location=p_base + mathutils.Vector((0.0, 0.034 * s_scale, 0.016 * s_scale)))
    bun = bpy.context.active_object
    bun.scale = (1.08, 0.92, 0.98)
    bpy.ops.object.transform_apply(scale=True)
    bun.data.materials.append(mat_hair)
    v2.ensure_cylindrical_uvs(bun, "Z")
    for p in bun.data.polygons:
        p.use_smooth = True
    hair_bun = join_parts([build_hair_vol("Hair_BunVol", 0.007, 0.014, 120.0, 0.0025, style_tag="sleek"), bun], "Hair_Bun")

    hair_hb_crop = join_parts([build_hair_vol("Hair_HBVol", 0.010, 0.026, 72.0, 0.0045),
                               make_cards("Hair_HBC", 110, 0.38, 1.54, 3.14, 0.018, 0.032, 0.018, 0.028, 0.28, 0.48, 0.42)], "Hair_HeadbandCrop")

    hair_style_objs = [hair_buzz, hair_fade, hair_short_crop, hair_curly, hair_afro, hair_braids, hair_locs, hair_ponytail, hair_bun, hair_hb_crop]

    # Eyebrows baked onto AthleteBody
    brows = v2.build_eyebrows(eye_l, eye_r, bvh_body, mat_hair, s_scale)
    body_obj.data.materials.append(mat_hair)
    eyebrow_ranges = []
    for br in brows:
        bpy.ops.object.select_all(action="DESELECT")
        br.select_set(True)
        bpy.context.view_layer.objects.active = br
        for p in br.data.polygons:
            p.material_index = 1
        start_v = len(body_obj.data.vertices)
        bpy.ops.object.select_all(action="DESELECT")
        body_obj.select_set(True)
        br.select_set(True)
        bpy.context.view_layer.objects.active = body_obj
        bpy.ops.object.join()
        eyebrow_ranges.append((start_v, len(body_obj.data.vertices)))

    acc_headband = v2.extract_shell(body_obj, "Acc_Headband", lambda x, y, z, _n: eye_z + 0.036 * s_scale <= z <= eye_z + 0.066 * s_scale, mat_headband, thickness=0.0020, smooth_iters=8, drape_top_offset=0.0055, drape_bottom_offset=0.0055)
    v2.ensure_cylindrical_uvs(acc_headband, "Z")

    max_arm_x = max(v.co.x for v in body_obj.data.vertices)
    sh_l_x = 0.215 * s_scale if is_male else 0.185 * s_scale
    acc_sleeve = v2.extract_shell(body_obj, "Acc_ArmSleeve", lambda x, y, z, _n: x > sh_l_x + 0.06 * s_scale and x < max_arm_x - 0.10 * s_scale and z > hip_z - 0.15 * s_scale, mat_sleeve, thickness=0.0010, smooth_iters=6, drape_top_offset=0.0040, drape_bottom_offset=0.0040)
    v2.ensure_cylindrical_uvs(acc_sleeve, "X")

    # 13 Blender 5.1-safe Shape Keys (ALL non-Basis explicitly reset to value=0.0!)
    body_obj.shape_key_add(name="Basis", from_mix=False)
    def add_key(nm, fn):
        sk = body_obj.shape_key_add(name=nm, from_mix=False)
        sk.value = 0.0
        for i, v in enumerate(body_obj.data.vertices):
            d = fn(v.co)
            if d is not None:
                sk.data[i].co = d

    add_key("Blink", lambda c: mathutils.Vector((c.x, c.y, c.z - 0.009 * s_scale)) if (c.y < eye_y + 0.015 * s_scale and abs(c.x) < 0.056 * s_scale and eye_z + 0.002 * s_scale < c.z < eye_z + 0.018 * s_scale) else None)
    add_key("EffortSquint", lambda c: mathutils.Vector((c.x, c.y, c.z - 0.0045 * s_scale)) if (c.y < eye_y + 0.015 * s_scale and abs(c.x) < 0.06 * s_scale and eye_z + 0.008 * s_scale < c.z < eye_z + 0.032 * s_scale) else None)
    add_key("MouthBreath", lambda c: mathutils.Vector((c.x, c.y + 0.003 * s_scale, c.z - 0.010 * s_scale)) if (c.y < eye_y + 0.05 * s_scale and abs(c.x) < 0.036 * s_scale and eye_z - 0.088 * s_scale < c.z < eye_z - 0.050 * s_scale) else None)
    add_key("Smile", lambda c: mathutils.Vector((c.x * 1.08, c.y - 0.002 * s_scale, c.z + 0.004 * s_scale)) if (c.y < eye_y + 0.05 * s_scale and 0.015 * s_scale < abs(c.x) < 0.048 * s_scale and eye_z - 0.080 * s_scale < c.z < eye_z - 0.048 * s_scale) else None)
    add_key("FaceJawWide", lambda c: mathutils.Vector((c.x * 1.13, c.y, c.z)) if (c.z > neck_z + 0.04 * s_scale and c.z < eye_z - 0.02 * s_scale and abs(c.x) > 0.02 * s_scale) else None)
    add_key("FaceNoseBroad", lambda c: mathutils.Vector((c.x * 1.18, c.y - 0.005 * s_scale, c.z)) if (c.y < eye_y + 0.02 * s_scale and abs(c.x) < 0.026 * s_scale and eye_z - 0.052 * s_scale < c.z < eye_z - 0.006 * s_scale) else None)
    add_key("FaceCheekHigh", lambda c: mathutils.Vector((c.x * 1.09, c.y - 0.006 * s_scale, c.z + 0.004 * s_scale)) if (c.y < eye_y + 0.05 * s_scale and 0.025 * s_scale < abs(c.x) < 0.075 * s_scale and eye_z - 0.042 * s_scale < c.z < eye_z + 0.002 * s_scale) else None)
    add_key("FaceBrowStrong", lambda c: mathutils.Vector((c.x, c.y - 0.008 * s_scale, c.z)) if (c.y < eye_y + 0.03 * s_scale and abs(c.x) < 0.068 * s_scale and eye_z + 0.010 * s_scale < c.z < eye_z + 0.042 * s_scale) else None)
    add_key("FaceLipsFull", lambda c: mathutils.Vector((c.x, c.y - 0.006 * s_scale, c.z)) if (c.y < eye_y + 0.03 * s_scale and abs(c.x) < 0.032 * s_scale and eye_z - 0.082 * s_scale < c.z < eye_z - 0.050 * s_scale) else None)
    add_key("FaceLong", lambda c: mathutils.Vector((c.x * 0.95, c.y, c.z + (c.z - eye_z) * 0.14)) if (c.z > neck_z + 0.03 * s_scale) else None)
    add_key("PhysiqueSprint", lambda c: mathutils.Vector((c.x * (1.0 + 0.065 * bell(c.z, shoulder_z - 0.10 * s_scale, 0.22 * s_scale) * (1.0 - smooth01(0.20 * s_scale, 0.34 * s_scale, abs(c.x))) + 0.075 * bell(c.z, knee_z + 0.56 * (upperleg_z - knee_z), 0.20 * s_scale)), c.y * (1.0 + 0.045 * bell(c.z, knee_z + 0.56 * (upperleg_z - knee_z), 0.20 * s_scale)), c.z)))
    add_key("PhysiqueDistance", lambda c: mathutils.Vector((c.x * (1.0 - 0.055 * bell(c.z, shoulder_z - 0.10 * s_scale, 0.22 * s_scale) * (1.0 - smooth01(0.20 * s_scale, 0.34 * s_scale, abs(c.x))) - 0.050 * bell(c.z, knee_z + 0.56 * (upperleg_z - knee_z), 0.20 * s_scale)), c.y * (1.0 - 0.040 * bell(c.z, knee_z + 0.56 * (upperleg_z - knee_z), 0.20 * s_scale)), c.z)))
    add_key("BodyTallLean", lambda c: mathutils.Vector((c.x * (1.0 - 0.038 * bell(c.z, shoulder_z - 0.10 * s_scale, 0.22 * s_scale) * (1.0 - smooth01(0.20 * s_scale, 0.34 * s_scale, abs(c.x))) - 0.035 * bell(c.z, knee_z + 0.56 * (upperleg_z - knee_z), 0.20 * s_scale)), c.y, c.z)))

    # 58-Bone Mixamo-compatible Rig fitted directly to V3 sculpted mesh landmarks!
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm_obj = bpy.context.active_object
    arm_obj.name = "AthleteRig"
    arm = arm_obj.data
    arm.edit_bones.remove(arm.edit_bones[0])

    def add_bone(name, head, tail, parent=None):
        b = arm.edit_bones.new(name)
        b.head = head
        if (tail - head).length < 0.006:
            tail = head + mathutils.Vector((0, 0, 0.01))
        b.tail = tail
        b.use_connect = False
        if parent is not None:
            b.parent = parent
        return b

    pelvis = mathutils.Vector((0.0, 0.01, hip_z))
    s1 = mathutils.Vector((0.0, 0.01, hip_z + 0.11 * s_scale))
    s2 = mathutils.Vector((0.0, 0.00, hip_z + 0.24 * s_scale))
    s3 = mathutils.Vector((0.0, 0.00, hip_z + 0.38 * s_scale))
    neck_p = mathutils.Vector((0.0, 0.00, neck_z))
    head_p = mathutils.Vector((0.0, skull_c.y * 0.25, neck_z + 0.065 * s_scale))

    b_hips = add_bone("Hips", pelvis, s1)
    b_spine = add_bone("Spine", s1, s2, b_hips)
    b_spine1 = add_bone("Spine1", s2, s3, b_spine)
    b_spine2 = add_bone("Spine2", s3, neck_p, b_spine1)
    b_neck = add_bone("Neck", neck_p, head_p, b_spine2)
    b_head = add_bone("Head", head_p, mathutils.Vector((0.0, skull_c.y * 0.2, crown_z)), b_neck)
    add_bone("LeftEye", eye_l, eye_l + mathutils.Vector((0, -0.025, 0)), b_head)
    add_bone("RightEye", eye_r, eye_r + mathutils.Vector((0, -0.025, 0)), b_head)

    def arm_pt(sign, frac_x):
        xt = sign * (0.20 * s_scale + frac_x * (max_arm_x - 0.20 * s_scale))
        pts = [v for v in all_vs if abs(v.x - xt) < 0.022 * s_scale and v.z > 0.72 * s_scale and v.z < shoulder_z + 0.06 * s_scale]
        if not pts:
            return mathutils.Vector((xt, 0.0, shoulder_z - frac_x * 0.56 * s_scale))
        return mathutils.Vector((xt, sum(p.y for p in pts) / len(pts), sum(p.z for p in pts) / len(pts)))

    shoulder_x = 0.20 * s_scale if is_male else 0.172 * s_scale
    for sign, pfx in [(1.0, "Left"), (-1.0, "Right")]:
        clav = mathutils.Vector((sign * 0.06 * s_scale, 0.0, clavicle_z))
        sh = mathutils.Vector((sign * shoulder_x, 0.01, shoulder_z))
        el = arm_pt(sign, 0.36)
        ha = arm_pt(sign, 0.72)
        h_tip = mathutils.Vector((sign * (max_arm_x - 0.01 * s_scale), ha.y, ha.z - 0.08 * s_scale))
        b_sh = add_bone(f"{pfx}Shoulder", clav, sh, b_spine2)
        b_arm = add_bone(f"{pfx}Arm", sh, el, b_sh)
        b_fa = add_bone(f"{pfx}ForeArm", el, ha, b_arm)
        add_bone(f"{pfx}ForeArmTwist", el.lerp(ha, 0.5), ha, b_fa)
        b_hand = add_bone(f"{pfx}Hand", ha, ha.lerp(h_tip, 0.48), b_fa)

        f_dir = (h_tip - ha).normalized()
        for f_idx, f_name, lat_y, f_len in [
            (1, "Thumb", -0.028, 0.055),
            (2, "Index", -0.022, 0.078),
            (3, "Middle", -0.004, 0.084),
            (4, "Ring", 0.014, 0.078),
            (5, "Pinky", 0.030, 0.064),
        ]:
            base = ha + f_dir * (0.065 if f_idx > 1 else 0.035) * s_scale + mathutils.Vector((0.0, lat_y * s_scale, 0.0))
            p1 = base
            p2 = base + f_dir * (f_len * 0.38 * s_scale)
            p3 = base + f_dir * (f_len * 0.72 * s_scale)
            p4 = base + f_dir * (f_len * s_scale)
            bf1 = add_bone(f"{pfx}Hand{f_name}1", p1, p2, b_hand)
            bf2 = add_bone(f"{pfx}Hand{f_name}2", p2, p3, bf1)
            add_bone(f"{pfx}Hand{f_name}3", p3, p4, bf2)

        hip_x = sign * (0.098 if is_male else 0.102) * s_scale
        ank = ank_l if sign > 0 else ank_r
        kn_band = slice_stats(all_vs, knee_z, 0.025 * s_scale, x_sign=int(sign))
        kn = kn_band["center"] if kn_band else mathutils.Vector((hip_x, 0.0, knee_z))
        ul = mathutils.Vector((hip_x, 0.0, upperleg_z))
        f1 = mathutils.Vector((ank.x, ank.y - 0.11 * s_scale, 0.035 * s_scale))
        f2 = mathutils.Vector((ank.x, ank.y - 0.20 * s_scale, 0.025 * s_scale))
        b_ul = add_bone(f"{pfx}UpLeg", ul, kn, b_hips)
        add_bone(f"{pfx}UpLegTwist", ul.lerp(kn, 0.5), kn, b_ul)
        b_lg = add_bone(f"{pfx}Leg", kn, ank, b_ul)
        b_ft = add_bone(f"{pfx}Foot", ank, f1, b_lg)
        add_bone(f"{pfx}ToeBase", f1, f2, b_ft)

    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"[v3-hybrid] {gender} bones={len(arm_obj.data.bones)} eyes={len(eye_objs)}")

    apparel_objs = [singlet_obj, crop_obj, shorts_obj, tights_obj, front_bib, rear_bib, hip_num]
    head_objs = hair_style_objs + [acc_headband]
    all_skinned = [body_obj] + eye_objs + apparel_objs + head_objs + [acc_sleeve]

    bpy.ops.object.select_all(action="DESELECT")
    for o in all_skinned:
        o.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_NAME")

    def pt_seg_dist(p, a, b):
        ab = b - a; l2 = ab.length_squared
        if l2 < 1e-8:
            return (p - a).length
        t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
        return (p - (a + ab * t)).length

    # Planar -Y UV projection on eyeballs so iris + dark limbal ring + pupil center EXACTLY straight ahead!
    for eo in eye_objs:
        ec = v2.vertex_centroid(eo)
        rad = max(0.010, max((v.co - ec).length for v in eo.data.vertices))
        uv_layer = eo.data.uv_layers.active or eo.data.uv_layers.new(name="UVMap")
        for poly in eo.data.polygons:
            for li in poly.loop_indices:
                co = eo.data.vertices[eo.data.loops[li].vertex_index].co
                rel = (co - ec) / rad
                # Front of eyeball faces -Y; map front hemisphere cleanly onto iris disk!
                u = 0.5 + rel.x * 0.48
                v = 0.5 + rel.z * 0.48
                uv_layer.data[li].uv = (max(0.02, min(0.98, u)), max(0.02, min(0.98, v)))
        eo.data.update()

    segs = [(b.name, body_obj.vertex_groups.get(b.name) or body_obj.vertex_groups.new(name=b.name), b.head_local.copy(), b.tail_local.copy())
            for b in arm_obj.data.bones
            if b.name not in ("LeftEye", "RightEye", "LeftForeArmTwist", "RightForeArmTwist", "LeftUpLegTwist", "RightUpLegTwist")]
    for v in body_obj.data.vertices:
        p = v.co
        scored = []
        for nm, vg, a, b in segs:
            if nm.startswith("Left") and p.x < -0.025:
                continue
            if nm.startswith("Right") and p.x > 0.025:
                continue
            if ("Arm" in nm or "Hand" in nm) and abs(p.x) < shoulder_x - 0.03:
                continue
            if nm in ("Spine", "Spine1", "Spine2") and abs(p.x) > shoulder_x + 0.02:
                continue
            scored.append((pt_seg_dist(p, a, b), nm, vg))
        scored.sort(key=lambda it: it[0])
        top = scored[:4]
        inv = [1.0 / (d * d + 0.0014) for d, _, _ in top]
        tot = sum(inv)
        for (_, _, vg), w in zip(top, inv):
            vg.add([v.index], w / tot, "REPLACE")

    eb_verts = set()
    for a, b in eyebrow_ranges:
        eb_verts.update(range(a, b))
    if eb_verts:
        for vg in body_obj.vertex_groups:
            vg.remove(list(eb_verts))
        body_obj.vertex_groups["Head"].add(list(eb_verts), 1.0, "REPLACE")

    for eo in eye_objs:
        ec = v2.vertex_centroid(eo)
        bn = "LeftEye" if ec.x >= 0 else "RightEye"
        vg_e = eo.vertex_groups.get(bn) or eo.vertex_groups.new(name=bn)
        vg_e.add(list(range(len(eo.data.vertices))), 1.0, "REPLACE")

    for ho in head_objs:
        if len(ho.data.vertices) > 0:
            vg_h = ho.vertex_groups.get("Head") or ho.vertex_groups.new(name="Head")
            vg_h.add(list(range(len(ho.data.vertices))), 1.0, "REPLACE")

    kd = mathutils.kdtree.KDTree(len(body_obj.data.vertices))
    for v in body_obj.data.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    body_vg_names = {vg.index: vg.name for vg in body_obj.vertex_groups}

    def copy_weights(target_obj, allowed):
        for bn in allowed:
            if not target_obj.vertex_groups.get(bn):
                target_obj.vertex_groups.new(name=bn)
        for v in target_obj.data.vertices:
            _, idx, _ = kd.find(v.co)
            weights = {}
            for g in body_obj.data.vertices[idx].groups:
                gn = body_vg_names.get(g.group)
                if gn in allowed and g.weight > 1e-4:
                    weights[gn] = g.weight
            if not weights:
                weights[next(iter(allowed))] = 1.0
            tot = sum(weights.values())
            for gn, w in weights.items():
                target_obj.vertex_groups[gn].add([v.index], w / tot, "REPLACE")

    copy_weights(singlet_obj, {"Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"})
    copy_weights(crop_obj, {"Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"})
    copy_weights(shorts_obj, {"Hips", "Spine", "Spine1", "LeftUpLeg", "RightUpLeg"})
    copy_weights(tights_obj, {"Hips", "Spine", "Spine1", "LeftUpLeg", "RightUpLeg"})
    copy_weights(front_bib, {"Spine", "Spine1", "Spine2"})
    copy_weights(rear_bib, {"Spine", "Spine1", "Spine2"})
    copy_weights(hip_num, {"Hips", "LeftUpLeg"})
    if len(acc_sleeve.data.vertices) > 0:
        copy_weights(acc_sleeve, {"LeftArm", "LeftForeArm"})

    blend_path = os.path.join(V3_OUT_BLEND, f"athlete_{gender}_v3.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    lod_info = {}
    for lod_idx, ratio in [(0, 1.0), (1, 0.55), (2, 0.28)]:
        if ratio < 1.0:
            bpy.ops.wm.open_mainfile(filepath=blend_path)
            arm_obj = bpy.data.objects["AthleteRig"]
            all_skinned = [o for o in bpy.data.objects if o.type == "MESH"]
            body_lod = bpy.data.objects["AthleteBody"]
            mod = body_lod.modifiers.new(f"LOD{lod_idx}", "DECIMATE")
            mod.ratio = ratio
            bpy.ops.object.select_all(action="DESELECT")
            body_lod.select_set(True)
            bpy.context.view_layer.objects.active = body_lod
            if body_lod.data.shape_keys:
                bpy.ops.object.shape_key_remove(all=True)
            bpy.ops.object.modifier_apply(modifier=mod.name)

        glb_path = os.path.join(OUT_GLB_DIR, f"athlete_{gender}_lod{lod_idx}.glb")
        bpy.ops.object.select_all(action="DESELECT")
        for o in all_skinned:
            o.select_set(True)
        arm_obj.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=glb_path, export_format="GLB", use_selection=True,
            export_yup=True, export_apply=False, export_animations=False,
            export_skins=True, export_morph=True, export_materials="EXPORT",
            export_draco_mesh_compression_enable=False,
        )
        tris = sum(len(p.vertices) - 2 for p in bpy.data.objects["AthleteBody"].data.polygons)
        lod_info[f"lod{lod_idx}"] = {"body_tris": tris, "bytes": os.path.getsize(glb_path)}
        print(f"[v3-hybrid] Exported athlete_{gender}_lod{lod_idx}.glb: {tris} tris, {os.path.getsize(glb_path)} bytes")

    return {"gender": gender, "height_m": target_height, "bones": len(bpy.data.objects["AthleteRig"].data.bones), "eyes": len(eye_objs), "lods": lod_info}


def render_v3_qc():
    def setup_lights():
        bpy.ops.object.light_add(type="SUN", location=(2.2, -3.5, 4.0))
        sun = bpy.context.active_object; sun.data.energy = 2.8; sun.rotation_euler = (0.78, 0.12, 0.55)
        bpy.ops.object.light_add(type="AREA", location=(-2.0, -2.5, 2.0))
        fill = bpy.context.active_object; fill.data.energy = 120.0; fill.data.size = 3.0

    def shoot(path, loc, target, lens=46, rx=840, ry=640):
        bpy.ops.object.camera_add(location=loc)
        cam = bpy.context.active_object; cam.data.lens = lens
        cam.rotation_euler = (mathutils.Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc = bpy.context.scene; sc.camera = cam; sc.render.engine = "BLENDER_EEVEE"
        sc.render.resolution_x = rx; sc.render.resolution_y = ry; sc.render.filepath = path
        bpy.ops.render.render(write_still=True)

    bpy.ops.wm.open_mainfile(filepath=os.path.join(V3_OUT_BLEND, "athlete_male_v3.blend"))
    for o in bpy.data.objects:
        if o.type == "MESH" and (o.name.startswith("Hair_") or o.name in ("CropTopMesh", "HalfTightsMesh", "Acc_Headband", "Acc_ArmSleeve")):
            o.hide_render = o.name != "Hair_Curly"
    setup_lights()
    shoot("/tmp/v3_male_full.png", (0.85, -3.1, 1.32), (0.0, 0.0, 0.96), lens=42)
    shoot("/tmp/v3_male_face_curly.png", (0.28, -0.82, 1.76), (0.0, -0.06, 1.69), lens=58)
    shoot("/tmp/v3_male_side.png", (2.8, -0.25, 1.25), (0.0, 0.0, 0.96), lens=44)

    bpy.ops.wm.open_mainfile(filepath=os.path.join(V3_OUT_BLEND, "athlete_female_v3.blend"))
    for o in bpy.data.objects:
        if o.type == "MESH" and (o.name.startswith("Hair_") or o.name in ("SingletMesh", "ShortsMesh", "Acc_Headband", "Acc_ArmSleeve")):
            o.hide_render = o.name != "Hair_Ponytail"
    setup_lights()
    shoot("/tmp/v3_female_full.png", (0.85, -2.7, 1.24), (0.0, 0.0, 1.00), lens=42)


def main():
    tex_paths = v2.generate_v3_textures()
    m = build_v3_athlete("male", MALE_TARGET, tex_paths)
    f = build_v3_athlete("female", None, tex_paths)
    print("[v3-hybrid] DONE:", json.dumps({"male": m, "female": f}, indent=2))
    render_v3_qc()


if __name__ == "__main__":
    main()
