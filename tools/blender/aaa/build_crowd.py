"""
NCFA College Track & Field 27 — Phase 6: 16-Archetype Instanced Crowd Builder
Generates:
  - 2K crowd PBR atlas: public/textures/aaa/crowd/crowd_atlas_{albedo,normal,roughness}.png
  - 16 distinct adult spectator/staff silhouettes exported to:
      public/models/aaa/crowd/spectators_lod0.glb (~140-260 tris/archetype)
      public/models/aaa/crowd/spectators_lod1.glb (~64-110 tris/archetype)
  - Editable source: tools/blender/aaa/source/crowd.blend
  - Inspection render: tools/blender/aaa/renders/crowd_review.png
"""
import json
import math
import os
import struct
import zlib
import bpy
import numpy as np
from mathutils import Vector

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_TEX_DIR = os.path.join(PROJECT_ROOT, "public", "textures", "aaa", "crowd")
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa", "crowd")
SRC_BLEND = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "source", "crowd.blend")
RENDER_PATH = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "renders", "crowd_review.png")
for d in (OUT_TEX_DIR, OUT_GLB_DIR, os.path.dirname(SRC_BLEND), os.path.dirname(RENDER_PATH)):
    os.makedirs(d, exist_ok=True)


def write_png_rgb(path, arr_uint8):
    h, w, _ = arr_uint8.shape

    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    scanlines = np.hstack([np.zeros((h, 1), dtype=np.uint8), arr_uint8.reshape(h, w * 3)])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", zlib.compress(scanlines.tobytes(), 6)))
        f.write(chunk(b"IEND", b""))


def generate_crowd_atlas():
    """Generate a crisp 2048x2048 fabric/skin/denim crowd atlas (neutralized shirt region for instanceColor tinting)."""
    print("[crowd] Generating 2K crowd atlas...")
    sz = 2048
    rng = np.random.default_rng(77)
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) / sz
    weave = (np.sin(xx * sz * 0.7) * np.cos(yy * sz * 0.7)) * 0.04
    albedo = np.ones((sz, sz, 3), dtype=np.float32) * 0.92 + weave[..., None]
    rough = np.full((sz, sz), 0.84, dtype=np.float32)
    # 4 quadrants: TL=shirt(neutral white so instanceColor tints cleanly), TR=jeans/pants, BL=skin tones, BR=caps/camera/props
    # TR: denim
    m_tr = (xx >= 0.5) & (yy < 0.5)
    albedo[m_tr] = np.array([0.24, 0.30, 0.39], dtype=np.float32)
    rough[m_tr] = 0.88
    # BL: skin palette neutral warm
    m_bl = (xx < 0.5) & (yy >= 0.5)
    albedo[m_bl] = np.array([0.62, 0.44, 0.34], dtype=np.float32)
    rough[m_bl] = 0.62
    # BR: dark accessories/gear
    m_br = (xx >= 0.5) & (yy >= 0.5)
    albedo[m_br] = np.array([0.16, 0.17, 0.20], dtype=np.float32)
    rough[m_br] = 0.42
    # Fine fabric grain
    noise = rng.normal(0.0, 0.02, (sz, sz, 1)).astype(np.float32)
    albedo = np.clip(albedo + noise, 0.05, 0.99)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "crowd_atlas_albedo.png"), (albedo * 255).astype(np.uint8))

    # Subtle fabric normal
    hmap = np.clip(0.5 + weave * 5.0 + noise[..., 0] * 2.0, 0, 1)
    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * 2.0
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * 2.0
    inv_l = 1.0 / np.sqrt(dx * dx + dy * dy + 1.0)
    n_rgb = np.stack([(-dx * inv_l * 0.5 + 0.5), (dy * inv_l * 0.5 + 0.5), (inv_l * 0.5 + 0.5)], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "crowd_atlas_normal.png"), np.clip(n_rgb * 255, 0, 255).astype(np.uint8))
    write_png_rgb(os.path.join(OUT_TEX_DIR, "crowd_atlas_roughness.png"), np.clip(np.stack([rough, rough, rough], axis=-1) * 255, 0, 255).astype(np.uint8))


def make_mat(name, color, roughness=0.80, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return m


def add_part(kind, loc, scale, rot, mat, segs=8):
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
    return o


def build_archetype(idx, lod, mats):
    """Build 1 of 16 distinct adult spectator/staff silhouettes (facing +Y in Blender -> -Z in glTF)."""
    segs = 8 if lod == 0 else 5
    seated = idx < 9
    cheering = idx in (3, 4, 9, 10, 11)
    clapping = idx in (1, 5, 12)
    hoodie = idx in (2, 4, 6, 10, 13)
    jacket = idx in (7, 11, 14)
    has_cap = idx in (0, 2, 5, 8, 11, 14, 15)
    is_coach = idx == 14
    is_photo = idx == 15

    shoulder_w = 0.42 + ((idx * 17) % 5) * 0.018
    head_r = 0.115
    shirt_m = mats["shirt"]
    pants_m = mats["pants"]
    skin_m = mats["skin"][idx % len(mats["skin"])]
    gear_m = mats["gear"]
    parts = []

    if seated:
        # Seated adult on riser: hips y~0.35m, knees forward +Y
        torso_z = 0.62
        head_z = 1.00
        parts.append(add_part("sphere", (0, -0.02, 0.36), (tw if False else shoulder_w * 0.96, 0.26, 0.24), (0, 0, 0), pants_m, segs))
        # Thighs extending forward
        for sx in (-0.105, 0.105):
            parts.append(add_part("cyl", (sx, 0.16, 0.33), (0.145, 0.145, 0.36), (math.pi / 2, 0, 0), pants_m, segs))
            parts.append(add_part("sphere", (sx, 0.32, 0.31), (0.14, 0.14, 0.14), (0, 0, 0), pants_m, segs))
            parts.append(add_part("cyl", (sx, 0.34, 0.16), (0.115, 0.115, 0.32), (0, 0, 0), pants_m, segs))
            parts.append(add_part("box", (sx, 0.38, 0.03), (0.10, 0.20, 0.06), (0, 0, 0), gear_m))
    else:
        torso_z = 1.15
        head_z = 1.56
        parts.append(add_part("sphere", (0, 0.0, 0.90), (shoulder_w * 0.92, 0.24, 0.24), (0, 0, 0), pants_m, segs))
        for sx in (-0.105, 0.105):
            parts.append(add_part("cyl", (sx, 0.0, 0.48), (0.14, 0.15, 0.88), (0, 0, 0), pants_m, segs))
            parts.append(add_part("box", (sx, 0.05, 0.035), (0.10, 0.22, 0.07), (0, 0, 0), gear_m))

    # Torso (slightly broader for hoodie/jacket) overlapping pelvis cleanly
    tw = shoulder_w * (1.06 if (hoodie or jacket) else 0.96)
    td = 0.24 if (hoodie or jacket) else 0.20
    parts.append(add_part("box" if lod == 1 else "cyl", (0, 0, torso_z), (tw, td, 0.56), (0, 0, 0), shirt_m, segs))
    # Shoulders rounded mass
    if lod == 0:
        parts.append(add_part("sphere", (0, 0, torso_z + 0.20), (tw * 1.10, td * 1.02, 0.22), (0, 0, 0), shirt_m, segs))
        if hoodie:
            parts.append(add_part("sphere", (0, -0.09, torso_z + 0.28), (0.24, 0.16, 0.15), (0, 0, 0), shirt_m, segs))

    # Neck & Head
    parts.append(add_part("cyl", (0, 0, head_z - 0.13), (0.11, 0.11, 0.14), (0, 0, 0), skin_m, max(5, segs - 1)))
    parts.append(add_part("sphere", (0, 0.01, head_z), (head_r * 1.8, head_r * 1.95, head_r * 2.1), (0, 0, 0), skin_m, segs))
    # Hair volume or baseball cap
    if has_cap:
        parts.append(add_part("sphere", (0, 0.0, head_z + 0.06), (0.215, 0.23, 0.13), (0, 0, 0), gear_m, segs))
        parts.append(add_part("box", (0, 0.13, head_z + 0.04), (0.18, 0.12, 0.02), (0.12, 0, 0), gear_m))
    elif lod == 0:
        parts.append(add_part("sphere", (0, -0.02, head_z + 0.05), (0.21, 0.22, 0.15), (0, 0, 0), gear_m, segs))

    # Arms anchored directly into shoulder joints (no floating gaps!)
    arm_m = shirt_m if (hoodie or jacket) else skin_m
    sh_z = torso_z + 0.19
    for sx in (-1, 1):
        parts.append(add_part("sphere", (sx * (tw * 0.48), 0.0, sh_z), (0.125, 0.125, 0.125), (0, 0, 0), shirt_m, segs))

    if cheering:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * (tw * 0.54), 0.04, sh_z + 0.20), (0.095, 0.095, 0.46), (-0.16, -sx * 0.22, 0), arm_m, segs))
    elif clapping:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * 0.17, 0.16, torso_z + 0.08), (0.095, 0.095, 0.44), (1.12, sx * 0.34, 0), arm_m, segs))
    elif is_coach:
        parts.append(add_part("cyl", (-tw * 0.50, 0.06, sh_z - 0.19), (0.095, 0.095, 0.44), (0.35, 0, 0), arm_m, segs))
        parts.append(add_part("cyl", (tw * 0.46, 0.12, sh_z - 0.14), (0.095, 0.095, 0.42), (0.92, 0.16, 0), arm_m, segs))
        parts.append(add_part("box", (0.14, 0.28, torso_z + 0.05), (0.24, 0.03, 0.32), (0.7, 0, 0), gear_m))
    elif is_photo:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * 0.18, 0.14, head_z - 0.14), (0.095, 0.095, 0.44), (1.28, sx * 0.30, 0), arm_m, segs))
        parts.append(add_part("box", (0, 0.22, head_z - 0.03), (0.18, 0.14, 0.12), (0, 0, 0), gear_m))
        parts.append(add_part("cyl", (0, 0.38, head_z - 0.03), (0.09, 0.09, 0.26), (math.pi / 2, 0, 0), gear_m, segs))
    else:
        for sx in (-1, 1):
            parts.append(add_part("cyl", (sx * (tw * 0.50), 0.03, sh_z - 0.20), (0.095, 0.095, 0.44), (0.12, sx * 0.06, 0), arm_m, segs))

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = f"Spec_{idx:02d}"
    obj.data.name = obj.name
    return obj


def export_collection_glb(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    return os.path.getsize(path)


def build_lod_set(lod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {
        "shirt": make_mat("CrowdShirt", (0.94, 0.94, 0.94), roughness=0.84),
        "pants": make_mat("CrowdPants", (0.20, 0.25, 0.33), roughness=0.88),
        "gear": make_mat("CrowdGear", (0.14, 0.15, 0.18), roughness=0.45),
        "skin": [
            make_mat("CrowdSkin0", (0.56, 0.36, 0.24), roughness=0.62),
            make_mat("CrowdSkin1", (0.78, 0.56, 0.42), roughness=0.62),
            make_mat("CrowdSkin2", (0.36, 0.22, 0.14), roughness=0.62),
        ],
    }
    objs = []
    for i in range(16):
        o = build_archetype(i, lod, mats)
        o.location = (0, 0, 0)
        objs.append(o)
    out_path = os.path.join(OUT_GLB_DIR, f"spectators_lod{lod}.glb")
    sz = export_collection_glb(objs, out_path)
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f"[crowd] Exported spectators_lod{lod}.glb: 16 archetypes, {total_tris} total tris, {sz} bytes")
    return objs, total_tris, sz


def render_review(objs):
    for i, o in enumerate(objs):
        col = i % 8
        row = i // 8
        o.location = ((col - 3.5) * 1.15, row * 2.0, 0.0)
        # Turn toward camera at -Y
        o.rotation_euler = (0, 0, math.pi)

    bpy.ops.mesh.primitive_plane_add(size=18, location=(0, 1.0, -0.01))
    bpy.context.active_object.data.materials.append(make_mat("Floor", (0.20, 0.22, 0.26), roughness=0.92))

    bpy.ops.object.light_add(type="SUN", location=(6, -10, 12))
    sun = bpy.context.active_object
    sun.data.energy = 3.0
    sun.rotation_euler = (0.78, 0.12, 0.35)

    bpy.ops.object.camera_add(location=(0.0, -10.0, 4.4))
    cam = bpy.context.active_object
    cam.data.lens = 35
    direction = Vector((0.0, 1.0, 0.9)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.filepath = RENDER_PATH
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)


def main():
    generate_crowd_atlas()
    _, t1, s1 = build_lod_set(1)
    objs0, t0, s0 = build_lod_set(0)
    manifest = {
        "schema_version": "1.0",
        "archetypes": 16,
        "lods": {
            "lod0": {"path": "./models/aaa/crowd/spectators_lod0.glb", "total_tris": t0, "avg_tris": round(t0 / 16), "bytes": s0},
            "lod1": {"path": "./models/aaa/crowd/spectators_lod1.glb", "total_tris": t1, "avg_tris": round(t1 / 16), "bytes": s1},
        },
    }
    with open(os.path.join(OUT_GLB_DIR, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    render_review(objs0)
    bpy.ops.wm.save_as_mainfile(filepath=SRC_BLEND)
    print(f"[crowd] Saved {SRC_BLEND} and rendered {RENDER_PATH}")


if __name__ == "__main__":
    main()
