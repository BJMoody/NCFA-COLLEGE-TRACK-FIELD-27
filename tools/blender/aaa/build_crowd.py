"""
NCFA College Track & Field 27 — V2 Optimized 16-Archetype Instanced Crowd Builder
Uses a SINGLE shared material + UV-encoded mask + vertex colors (`COLOR_0`):
  - uv.x < 0.5  => shirt/jersey region (tinted by Three.js instanceColor!)
  - uv.x >= 0.5 => pants/skin/gear/hair region (rendered from vertex COLOR_0 untouched!)
Result: drops crowd from 64 draw calls / ~2.05M tris to 16 draw calls / ~180k tris!
"""
import json
import math
import os
import bpy
from mathutils import Vector

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa", "crowd")
SRC_BLEND = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "source", "crowd.blend")
RENDER_PATH = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "renders", "crowd_review.png")
for d in (OUT_GLB_DIR, os.path.dirname(SRC_BLEND), os.path.dirname(RENDER_PATH)):
    os.makedirs(d, exist_ok=True)


def make_shared_mat():
    m = bpy.data.materials.new("CrowdSharedMat")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.84
    bsdf.inputs["Metallic"].default_value = 0.0
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def add_part(kind, loc, scale, rot, color_rgba, is_shirt, mat, segs=7):
    if kind == "box":
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    elif kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=max(4, segs - 2), radius=0.5, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=0.5, depth=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True

    # Encode shirt mask in UV.x (0.25 = shirt tintable, 0.75 = fixed vertex color)
    uv = o.data.uv_layers.active or o.data.uv_layers.new(name="UVMap")
    u_val = 0.25 if is_shirt else 0.75
    for poly in o.data.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = (u_val, 0.5)

    # Bake base color into linear vertex color layer "Col"
    col_attr = o.data.color_attributes.get("Col") or o.data.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    rgba = (1.0, 1.0, 1.0, 1.0) if is_shirt else color_rgba
    for i in range(len(col_attr.data)):
        col_attr.data[i].color = rgba
    return o


def build_archetype(idx, lod, mat):
    segs = 7 if lod == 0 else 5
    seated = idx < 9
    cheering = idx in (3, 4, 9, 10, 11)
    clapping = idx in (1, 5, 12)
    hoodie = idx in (2, 4, 6, 10, 13)
    jacket = idx in (7, 11, 14)
    has_cap = idx in (0, 2, 5, 8, 11, 14, 15)
    is_coach = idx == 14
    is_photo = idx == 15

    shoulder_w = 0.42 + ((idx * 17) % 5) * 0.018
    skins = [
        (0.56, 0.36, 0.24, 1.0),
        (0.78, 0.56, 0.42, 1.0),
        (0.36, 0.22, 0.14, 1.0),
        (0.68, 0.46, 0.32, 1.0),
    ]
    skin_c = skins[idx % len(skins)]
    pants_c = (0.18, 0.23, 0.32, 1.0) if (idx % 3 != 0) else (0.12, 0.13, 0.15, 1.0)
    gear_c = (0.10, 0.11, 0.14, 1.0)
    parts = []

    if seated:
        torso_z = 0.62
        head_z = 1.00
        parts.append(add_part("box", (0, -0.02, 0.36), (shoulder_w * 0.90, 0.25, 0.22), (0, 0, 0), pants_c, False, mat, segs))
        for sx in (-0.105, 0.105):
            parts.append(add_part("cyl", (sx, 0.17, 0.33), (0.14, 0.14, 0.35), (math.pi / 2, 0, 0), pants_c, False, mat, segs))
            parts.append(add_part("cyl", (sx, 0.34, 0.16), (0.11, 0.11, 0.32), (0, 0, 0), pants_c, False, mat, segs))
            if lod == 0:
                parts.append(add_part("box", (sx, 0.38, 0.03), (0.10, 0.20, 0.06), (0, 0, 0), gear_c, False, mat, segs))
    else:
        torso_z = 1.15
        head_z = 1.56
        parts.append(add_part("box", (0, 0.0, 0.90), (shoulder_w * 0.88, 0.23, 0.22), (0, 0, 0), pants_c, False, mat, segs))
        for sx in (-0.105, 0.105):
            parts.append(add_part("cyl", (sx, 0.0, 0.48), (0.135, 0.145, 0.88), (0, 0, 0), pants_c, False, mat, segs))
            if lod == 0:
                parts.append(add_part("box", (sx, 0.05, 0.035), (0.10, 0.22, 0.07), (0, 0, 0), gear_c, False, mat, segs))

    tw = shoulder_w * (1.06 if (hoodie or jacket) else 0.96)
    td = 0.24 if (hoodie or jacket) else 0.20
    parts.append(add_part("box" if lod == 1 else "cyl", (0, 0, torso_z), (tw, td, 0.56), (0, 0, 0), (1, 1, 1, 1), True, mat, segs))
    if lod == 0:
        parts.append(add_part("sphere", (0, 0, torso_z + 0.20), (tw * 1.08, td * 1.02, 0.21), (0, 0, 0), (1, 1, 1, 1), True, mat, segs))
        if hoodie:
            parts.append(add_part("sphere", (0, -0.09, torso_z + 0.27), (0.24, 0.16, 0.14), (0, 0, 0), (1, 1, 1, 1), True, mat, segs))

    parts.append(add_part("sphere", (0, 0.01, head_z), (0.20, 0.21, 0.24), (0, 0, 0), skin_c, False, mat, segs))
    if has_cap:
        parts.append(add_part("sphere", (0, 0.0, head_z + 0.06), (0.215, 0.23, 0.13), (0, 0, 0), gear_c, False, mat, segs))
        if lod == 0:
            parts.append(add_part("box", (0, 0.13, head_z + 0.04), (0.18, 0.12, 0.02), (0.12, 0, 0), gear_c, False, mat, segs))
    elif lod == 0:
        parts.append(add_part("sphere", (0, -0.02, head_z + 0.05), (0.21, 0.22, 0.15), (0, 0, 0), gear_c, False, mat, segs))

    arm_is_shirt = hoodie or jacket
    sh_z = torso_z + 0.19
    if cheering:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * (tw * 0.54), 0.04, sh_z + 0.20), (0.092, 0.092, 0.45), (-0.16, -sx * 0.22, 0), skin_c, arm_is_shirt, mat, segs))
    elif clapping:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * 0.17, 0.16, torso_z + 0.08), (0.092, 0.092, 0.43), (1.12, sx * 0.34, 0), skin_c, arm_is_shirt, mat, segs))
    elif is_coach:
        parts.append(add_part("cyl", (-tw * 0.50, 0.06, sh_z - 0.19), (0.092, 0.092, 0.43), (0.35, 0, 0), skin_c, arm_is_shirt, mat, segs))
        parts.append(add_part("cyl", (tw * 0.46, 0.12, sh_z - 0.14), (0.092, 0.092, 0.42), (0.92, 0.16, 0), skin_c, arm_is_shirt, mat, segs))
        parts.append(add_part("box", (0.14, 0.28, torso_z + 0.05), (0.24, 0.03, 0.32), (0.7, 0, 0), gear_c, False, mat, segs))
    elif is_photo:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * 0.18, 0.14, head_z - 0.14), (0.092, 0.092, 0.43), (1.28, sx * 0.30, 0), skin_c, arm_is_shirt, mat, segs))
        parts.append(add_part("box", (0, 0.22, head_z - 0.03), (0.18, 0.14, 0.12), (0, 0, 0), gear_c, False, mat, segs))
        parts.append(add_part("cyl", (0, 0.38, head_z - 0.03), (0.09, 0.09, 0.26), (math.pi / 2, 0, 0), gear_c, False, mat, segs))
    else:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * (tw * 0.50), 0.03, sh_z - 0.20), (0.092, 0.092, 0.43), (0.12, sx * 0.06, 0), skin_c, arm_is_shirt, mat, segs))

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = f"Spec_{idx:02d}"
    obj.data.name = obj.name
    return obj


def build_lod_set(lod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = make_shared_mat()
    objs = []
    for i in range(16):
        o = build_archetype(i, lod, mat)
        o.location = (0, 0, 0)
        objs.append(o)
    out_path = os.path.join(OUT_GLB_DIR, f"spectators_lod{lod}.glb")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
    )
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    sz = os.path.getsize(out_path)
    print(f"[crowd-v2] Exported spectators_lod{lod}.glb: 16 single-primitive archetypes, {total_tris} tris, {sz} bytes")
    return objs, total_tris, sz


def render_review(objs):
    for i, o in enumerate(objs):
        o.location = ((i % 8 - 3.5) * 1.15, (i // 8) * 2.0, 0.0)
        o.rotation_euler = (0, 0, math.pi)
    bpy.ops.mesh.primitive_plane_add(size=18, location=(0, 1.0, -0.01))
    bpy.ops.object.light_add(type="SUN", location=(6, -10, 12))
    bpy.context.active_object.data.energy = 3.0
    bpy.context.active_object.rotation_euler = (0.78, 0.12, 0.35)
    bpy.ops.object.camera_add(location=(0.0, -10.0, 4.4))
    cam = bpy.context.active_object
    cam.data.lens = 35
    cam.rotation_euler = (Vector((0.0, 1.0, 0.9)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    bpy.context.scene.render.engine = "BLENDER_EEVEE"
    bpy.context.scene.render.resolution_x = 1280
    bpy.context.scene.render.resolution_y = 720
    bpy.context.scene.render.filepath = RENDER_PATH
    bpy.ops.render.render(write_still=True)


def main():
    _, t1, s1 = build_lod_set(1)
    objs0, t0, s0 = build_lod_set(0)
    with open(os.path.join(OUT_GLB_DIR, "manifest.json"), "w") as f:
        json.dump({
            "schema_version": "2.0",
            "archetypes": 16,
            "single_material_per_archetype": True,
            "lods": {
                "lod0": {"path": "./models/aaa/crowd/spectators_lod0.glb", "total_tris": t0, "avg_tris": round(t0 / 16), "bytes": s0},
                "lod1": {"path": "./models/aaa/crowd/spectators_lod1.glb", "total_tris": t1, "avg_tris": round(t1 / 16), "bytes": s1},
            },
        }, f, indent=2)
    render_review(objs0)
    bpy.ops.wm.save_as_mainfile(filepath=SRC_BLEND)


if __name__ == "__main__":
    main()
