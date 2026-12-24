"""
NCFA College Track & Field 27 — Phase 4: Championship Track PBR & Modular Field Props
Generates:
  - 2K tileable non-directional Mondo WS rubber PBR maps (albedo, normal, roughness, ao)
  - 2K tileable mowed infield turf PBR maps (albedo, normal, roughness)
  - 7 modular 3D GLB props in public/models/aaa/track/:
      starting_block.glb, lane_speaker.glb, break_cone.glb,
      water_jump.glb, long_jump_pit.glb, pole_vault_venue.glb, throwing_cage.glb
  - Editable source: tools/blender/aaa/source/track_props.blend
  - Inspection render: tools/blender/aaa/renders/track_props_review.png
"""
import json
import math
import os
import struct
import zlib
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_TEX_DIR = os.path.join(PROJECT_ROOT, "public", "textures", "aaa", "track")
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa", "track")
SRC_BLEND = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "source", "track_props.blend")
RENDER_PATH = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "renders", "track_props_review.png")
for d in (OUT_TEX_DIR, OUT_GLB_DIR, os.path.dirname(SRC_BLEND), os.path.dirname(RENDER_PATH)):
    os.makedirs(d, exist_ok=True)


def write_png_rgb(path, arr_uint8):
    """arr_uint8 shape: (H, W, 3) uint8"""
    h, w, _ = arr_uint8.shape

    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    scanlines = np.hstack([np.zeros((h, 1), dtype=np.uint8), arr_uint8.reshape(h, w * 3)])
    raw = scanlines.tobytes()
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", zlib.compress(raw, 6)))
        f.write(chunk(b"IEND", b""))


def tileable_fbm(sz, octaves=(4, 8, 16, 32, 64), weights=(0.35, 0.25, 0.18, 0.13, 0.09), seed=42):
    rng = np.random.default_rng(seed)
    out = np.zeros((sz, sz), dtype=np.float32)
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) / sz
    for freq, w in zip(octaves, weights):
        grid = rng.random((freq, freq), dtype=np.float32)
        fx = xx * freq
        fy = yy * freq
        x0 = np.floor(fx).astype(np.int32) % freq
        y0 = np.floor(fy).astype(np.int32) % freq
        x1 = (x0 + 1) % freq
        y1 = (y0 + 1) % freq
        tx = fx - np.floor(fx)
        ty = fy - np.floor(fy)
        ux = tx * tx * (3.0 - 2.0 * tx)
        uy = ty * ty * (3.0 - 2.0 * ty)
        a = grid[y0, x0]
        b = grid[y0, x1]
        c = grid[y1, x0]
        d = grid[y1, x1]
        val = a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy
        out += val * w
    out -= out.min()
    out /= max(1e-6, out.max())
    return out


def height_to_normal(hmap, strength=3.0):
    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * strength
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(hmap)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([(nx * inv_len * 0.5 + 0.5), (ny * inv_len * 0.5 + 0.5), (nz * inv_len * 0.5 + 0.5)], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def generate_track_textures():
    """Generate seamless 1024/2048 Mondo WS non-directional pebbled rubber + mowed turf PBR maps."""
    print("[track] Generating 2K Mondo WS rubber PBR maps...")
    sz = 2048
    # Fast tileable organic pebbled heightfield via multi-frequency value noise + ridged cellular granules
    rng = np.random.default_rng(1927)
    base_fbm = tileable_fbm(sz, octaves=(16, 32, 64, 128, 256), weights=(0.12, 0.20, 0.26, 0.24, 0.18), seed=101)
    # Worley-like cellular domes on a jittered 96x96 tile grid (non-directional vulcanized granules)
    cells = 96
    jitter_x = rng.uniform(0.15, 0.85, (cells, cells)).astype(np.float32)
    jitter_y = rng.uniform(0.15, 0.85, (cells, cells)).astype(np.float32)
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) * (cells / sz)
    cx = np.floor(xx).astype(np.int32)
    cy = np.floor(yy).astype(np.int32)
    min_d2 = np.full((sz, sz), 10.0, dtype=np.float32)
    for dy_c in (-1, 0, 1):
        for dx_c in (-1, 0, 1):
            nx = (cx + dx_c) % cells
            ny = (cy + dy_c) % cells
            px = (cx + dx_c) + jitter_x[ny, nx]
            py = (cy + dy_c) + jitter_y[ny, nx]
            d2 = (xx - px) ** 2 + (yy - py) ** 2
            min_d2 = np.minimum(min_d2, d2)

    pebble = np.clip(1.0 - np.sqrt(min_d2) * 1.45, 0.0, 1.0)
    pebble = np.power(pebble, 0.65)
    # Combine organic granule domes + fine vulcanized pore grit
    grain = rng.normal(0.0, 0.04, (sz, sz)).astype(np.float32)
    hmap = np.clip(pebble * 0.68 + base_fbm * 0.28 + grain, 0.0, 1.0)

    # Neutral-calibrated albedo (white/light gray multiplied cleanly by venue trackColor in Three.js!)
    speckle = (rng.random((sz, sz), dtype=np.float32) > 0.992).astype(np.float32)
    dark_pit = (hmap < 0.26).astype(np.float32)
    lum = np.clip(0.84 + hmap * 0.22 - dark_pit * 0.14 + speckle * 0.12, 0.55, 1.0)
    albedo = np.stack([lum, lum * 0.985, lum * 0.97], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "track_albedo.png"), np.clip(albedo * 255.0, 0, 255).astype(np.uint8))

    # Normal map (crisp grazing rubber sheen)
    normal = height_to_normal(hmap, strength=5.2)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "track_normal.png"), normal)

    # Roughness: valleys matte (0.90), granule peaks slightly satin (0.64)
    rough = np.clip(0.90 - hmap * 0.26 + base_fbm * 0.06, 0.58, 0.95)
    rough_rgb = np.stack([rough, rough, rough], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "track_roughness.png"), np.clip(rough_rgb * 255.0, 0, 255).astype(np.uint8))

    # AO map: darker inside inter-granule cavities
    ao = np.clip(0.60 + hmap * 0.40, 0.52, 1.0)
    ao_rgb = np.stack([ao, ao, ao], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "track_ao.png"), np.clip(ao_rgb * 255.0, 0, 255).astype(np.uint8))

    print("[track] Generating 2K mowed infield turf PBR maps...")
    # Alternating mowed stripes along X axis + blade noise
    xs = np.linspace(0, 1, sz, endpoint=False, dtype=np.float32)
    stripe_wave = (np.sin(xs * math.pi * 16.0) > 0).astype(np.float32)
    # Soft feather across stripe edge
    stripe_soft = np.clip(0.5 + 4.0 * np.sin(xs * math.pi * 16.0), 0.0, 1.0)[None, :]
    turf_fbm = tileable_fbm(sz, octaves=(8, 24, 64, 160), weights=(0.25, 0.28, 0.27, 0.20), seed=303)
    blades = rng.normal(0.0, 0.035, (sz, sz)).astype(np.float32)
    r_c = np.clip(0.21 + stripe_soft * 0.075 + turf_fbm * 0.07 + blades, 0.14, 0.42)
    g_c = np.clip(0.41 + stripe_soft * 0.095 + turf_fbm * 0.11 + blades, 0.28, 0.62)
    b_c = np.clip(0.16 + stripe_soft * 0.035 + turf_fbm * 0.04 + blades * 0.5, 0.08, 0.28)
    turf_albedo = np.stack([r_c, g_c, b_c], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "turf_albedo.png"), np.clip(turf_albedo * 255.0, 0, 255).astype(np.uint8))

    turf_h = np.clip(turf_fbm * 0.6 + blades * 4.0 + 0.2, 0.0, 1.0)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "turf_normal.png"), height_to_normal(turf_h, strength=2.6))

    turf_rough = np.clip(0.84 + (1.0 - stripe_soft) * 0.08 + turf_fbm * 0.06, 0.76, 0.98)
    turf_rough_rgb = np.stack([turf_rough, turf_rough, turf_rough], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, "turf_roughness.png"), np.clip(turf_rough_rgb * 255.0, 0, 255).astype(np.uint8))


# ---------------------------------------------------------------------------
# Material helpers
# ---------------------------------------------------------------------------
def make_mat(name, color, roughness=0.5, metallic=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND" if hasattr(m, "blend_method") else "OPAQUE"
    return m


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.materials.append(mat)
    return o


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def join_objects(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = name
    res.data.name = name
    return res


def export_glb(obj, filename):
    path = os.path.join(OUT_GLB_DIR, filename)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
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


# ---------------------------------------------------------------------------
# 7 Modular Track & Field Props
# ---------------------------------------------------------------------------
def build_starting_block():
    alu = make_mat("BlockAlu", (0.76, 0.79, 0.83), roughness=0.28, metallic=0.88)
    dark_alu = make_mat("BlockDarkAlu", (0.14, 0.16, 0.19), roughness=0.38, metallic=0.72)
    rubber = make_mat("BlockRubber", (0.06, 0.06, 0.07), roughness=0.88)
    accent = make_mat("BlockAccent", (0.94, 0.74, 0.08), roughness=0.35, metallic=0.1)

    parts = []
    # Main slotted center spine rail (+X forward in Blender -> +X in glTF!)
    parts.append(add_box("Rail", (0.90, 0.076, 0.036), (-0.08, 0.0, 0.018), alu, bevel=0.004))
    parts.append(add_box("RailSlot", (0.78, 0.024, 0.010), (-0.08, 0.0, 0.034), dark_alu))
    # Rear anchor cap + false-start transducer box
    parts.append(add_box("RearCap", (0.09, 0.11, 0.062), (-0.54, 0.0, 0.031), dark_alu, bevel=0.006))
    parts.append(add_box("TransducerLED", (0.02, 0.05, 0.014), (-0.585, 0.0, 0.042), accent))
    # Front anchor cross-bar
    parts.append(add_box("FrontAnchor", (0.06, 0.16, 0.026), (0.35, 0.0, 0.013), dark_alu, bevel=0.003))
    # 6 track anchor pins slightly embedded
    for px in (-0.52, -0.52, 0.35, 0.35):
        pass
    for px, py in ((-0.52, -0.04), (-0.52, 0.04), (0.35, -0.06), (0.35, 0.06)):
        parts.append(add_cyl("AnchorPin", 0.006, 0.022, (px, py, 0.011), dark_alu, verts=8))

    # Front (LEFT foot: Blender +Y -> glTF -Z) & Rear (RIGHT foot: Blender -Y -> glTF +Z) adjustable pedals
    for px, py, tilt, ang_lbl in ((0.08, 0.115, -0.68, "L"), (-0.19, -0.115, -0.76, "R")):
        # Bracket gusset connecting rail to pedal
        parts.append(add_box(f"Bracket_{ang_lbl}", (0.09, 0.065, 0.04), (px - 0.02, py * 0.65, 0.036), alu, bevel=0.003))
        parts.append(add_box(f"Pedal_{ang_lbl}", (0.028, 0.145, 0.185), (px, py, 0.088), alu, rot=(0, tilt, 0), bevel=0.004))
        parts.append(add_box(f"Pad_{ang_lbl}", (0.016, 0.132, 0.168), (px + 0.016, py, 0.094), rubber, rot=(0, tilt, 0), bevel=0.002))
        # High-grip horizontal ridges
        for k in (-0.048, -0.016, 0.016, 0.048):
            parts.append(add_box(f"Ridge_{ang_lbl}", (0.008, 0.126, 0.008), (px + 0.022 + k * math.sin(tilt), py, 0.094 + k * math.cos(tilt)), dark_alu, rot=(0, tilt, 0)))

    return join_objects(parts, "StartingBlock")


def build_lane_speaker():
    shell = make_mat("SpkShell", (0.10, 0.11, 0.14), roughness=0.52, metallic=0.18)
    grille = make_mat("SpkGrille", (0.34, 0.37, 0.42), roughness=0.35, metallic=0.82)
    accent = make_mat("SpkTrim", (0.94, 0.74, 0.08), roughness=0.40)

    parts = []
    # Angled weatherproof monitor box facing +X
    parts.append(add_box("SpkBody", (0.17, 0.23, 0.21), (0.0, 0.0, 0.125), shell, rot=(0, -0.26, 0), bevel=0.016))
    parts.append(add_box("SpkBaffle", (0.022, 0.195, 0.165), (0.082, 0.0, 0.142), grille, rot=(0, -0.26, 0), bevel=0.004))
    parts.append(add_box("SpkStripe", (0.012, 0.195, 0.016), (0.096, 0.0, 0.072), accent, rot=(0, -0.26, 0)))
    # Dual rubber sled feet flush on z=0
    parts.append(add_box("FootL", (0.20, 0.032, 0.024), (-0.01, -0.09, 0.012), shell, bevel=0.004))
    parts.append(add_box("FootR", (0.20, 0.032, 0.024), (-0.01, 0.09, 0.012), shell, bevel=0.004))
    # Carry handle on top rear
    parts.append(add_cyl("Handle", 0.011, 0.11, (-0.06, 0.0, 0.232), shell, rot=(math.pi / 2, 0, 0), verts=10))
    return join_objects(parts, "LaneSpeaker")


def build_break_cone():
    base_m = make_mat("ConeBase", (0.06, 0.06, 0.07), roughness=0.90)
    orange = make_mat("ConeOrange", (0.98, 0.34, 0.05), roughness=0.42)
    white = make_mat("ConeReflect", (0.95, 0.96, 0.98), roughness=0.22, metallic=0.15)

    parts = []
    parts.append(add_box("Base", (0.28, 0.28, 0.035), (0, 0, 0.0175), base_m, bevel=0.008))
    bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=0.105, radius2=0.024, depth=0.34, location=(0, 0, 0.205))
    cone = bpy.context.active_object
    cone.data.materials.append(orange)
    for p in cone.data.polygons:
        p.use_smooth = True
    parts.append(cone)

    bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=0.066, radius2=0.048, depth=0.075, location=(0, 0, 0.24))
    collar = bpy.context.active_object
    collar.data.materials.append(white)
    for p in collar.data.polygons:
        p.use_smooth = True
    parts.append(collar)

    return join_objects(parts, "BreakCone")


def build_water_jump():
    concrete = make_mat("WJConcrete", (0.64, 0.66, 0.68), roughness=0.88)
    water = make_mat("WJWater", (0.12, 0.56, 0.78), roughness=0.06, metallic=0.08, alpha=0.72)
    white = make_mat("WJWhite", (0.95, 0.96, 0.97), roughness=0.42)
    black = make_mat("WJBlack", (0.07, 0.07, 0.08), roughness=0.46)
    steel = make_mat("WJSteel", (0.72, 0.75, 0.79), roughness=0.30, metallic=0.85)

    parts = []
    # Concrete perimeter coping curb (3.66m x 3.66m basin)
    parts.append(add_box("CurbL", (3.86, 0.14, 0.14), (0, -1.90, 0.03), concrete, bevel=0.015))
    parts.append(add_box("CurbR", (3.86, 0.14, 0.14), (0, 1.90, 0.03), concrete, bevel=0.015))
    parts.append(add_box("CurbFront", (0.16, 3.94, 0.16), (-1.88, 0, 0.04), concrete, bevel=0.015))
    parts.append(add_box("CurbBack", (0.16, 3.94, 0.12), (1.88, 0, 0.02), concrete, bevel=0.015))
    # Shallow cyan water surface
    parts.append(add_box("Water", (3.62, 3.66, 0.02), (0.0, 0.0, 0.01), water))
    # Sloped dark-blue pit floor hint underneath
    parts.append(add_box("PitFloor", (3.62, 3.66, 0.03), (0.0, 0.0, -0.02), make_mat("WJFloor", (0.09, 0.28, 0.42), roughness=0.65)))

    # 3.66m wide steeple barrier at front lip (x=-1.83, top height = 0.914m)
    for ly in (-1.55, -0.52, 0.52, 1.55):
        parts.append(add_box("Leg", (0.09, 0.09, 0.84), (-1.83, ly, 0.42), white, bevel=0.006))
        parts.append(add_box("BaseFoot", (0.28, 0.16, 0.03), (-1.83, ly, 0.015), steel))
    # Striped timber top beam (0.127m square section)
    for k in range(7):
        y0 = -1.83 + (k + 0.5) * (3.66 / 7.0)
        parts.append(add_box(f"Stripe_{k}", (0.14, 3.66 / 7.0 - 0.002, 0.13), (-1.83, y0, 0.849), black if k % 2 == 1 else white, bevel=0.006))
    return join_objects(parts, "WaterJump")


def build_long_jump_pit():
    sand = make_mat("LJSand", (0.85, 0.74, 0.55), roughness=0.96)
    curb = make_mat("LJCurb", (0.82, 0.83, 0.85), roughness=0.78)
    board_w = make_mat("LJBoard", (0.96, 0.97, 0.98), roughness=0.45)
    red = make_mat("LJPlasticine", (0.78, 0.16, 0.12), roughness=0.58)

    parts = []
    # 9.0m x 3.2m framed sand pit
    parts.append(add_box("FrameN", (9.30, 0.18, 0.09), (0, -1.69, 0.045), curb, bevel=0.012))
    parts.append(add_box("FrameS", (9.30, 0.18, 0.09), (0, 1.69, 0.045), curb, bevel=0.012))
    parts.append(add_box("FrameW", (0.18, 3.56, 0.09), (-4.59, 0, 0.045), curb, bevel=0.012))
    parts.append(add_box("FrameE", (0.18, 3.56, 0.09), (4.59, 0, 0.045), curb, bevel=0.012))

    # Subdivided sand bed with gentle raked ripple texture
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=10, size=1.0, location=(0, 0, 0.035))
    bed = bpy.context.active_object
    bed.scale = (9.0, 3.2, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    for v in bed.data.vertices:
        v.co.z += 0.012 * math.sin(v.co.x * 3.8) + 0.008 * math.cos(v.co.y * 4.5)
    bed.data.materials.append(sand)
    for p in bed.data.polygons:
        p.use_smooth = True
    parts.append(bed)

    # Take-off board (2.0m ahead of pit lip)
    parts.append(add_box("Board", (0.20, 1.22, 0.03), (-6.60, 0, 0.015), board_w, bevel=0.004))
    parts.append(add_box("Plasticine", (0.10, 1.22, 0.032), (-6.45, 0, 0.016), red, bevel=0.003))
    return join_objects(parts, "LongJumpPit")


def build_pole_vault_venue():
    mat_blue = make_mat("PVBlue", (0.09, 0.30, 0.64), roughness=0.72)
    mat_top = make_mat("PVTop", (0.14, 0.42, 0.80), roughness=0.80)
    mat_skirt = make_mat("PVSkirt", (0.06, 0.14, 0.30), roughness=0.68)
    steel = make_mat("PVSteel", (0.76, 0.79, 0.84), roughness=0.28, metallic=0.88)
    bar_m = make_mat("PVBar", (0.98, 0.86, 0.12), roughness=0.35)

    parts = []
    # Main rear landing pad + side wing sections framing the plant-box notch
    parts.append(add_box("MainPad", (4.2, 5.4, 0.78), (0.9, 0, 0.39), mat_blue, bevel=0.09))
    parts.append(add_box("WingL", (2.0, 2.0, 0.78), (-2.0, -1.7, 0.39), mat_blue, bevel=0.08))
    parts.append(add_box("WingR", (2.0, 2.0, 0.78), (-2.0, 1.7, 0.39), mat_blue, bevel=0.08))
    parts.append(add_box("TopPad", (4.1, 5.3, 0.08), (0.9, 0, 0.79), mat_top, bevel=0.04))
    parts.append(add_box("BaseDeck", (6.2, 5.45, 0.08), (-0.1, 0, 0.04), mat_skirt, bevel=0.02))
    # Steel plant box
    parts.append(add_box("PlantBox", (1.05, 0.62, 0.04), (-1.9, 0, 0.02), steel))
    # Twin upright standards + crossbar
    for sy in (-2.25, 2.25):
        parts.append(add_box("StdBase", (0.95, 0.18, 0.08), (-1.35, sy, 0.04), steel))
        parts.append(add_cyl("StdPost", 0.045, 5.2, (-1.35, sy, 2.64), steel, verts=12))
    parts.append(add_cyl("Crossbar", 0.018, 4.5, (-1.35, 0, 4.45), bar_m, rot=(math.pi / 2, 0, 0), verts=10))
    return join_objects(parts, "PoleVaultVenue")


def build_throwing_cage():
    steel = make_mat("CageSteel", (0.62, 0.66, 0.70), roughness=0.34, metallic=0.84)
    pad = make_mat("CagePad", (0.58, 0.11, 0.14), roughness=0.65)
    conc = make_mat("CageConcrete", (0.72, 0.74, 0.76), roughness=0.88)
    rim = make_mat("CageRim", (0.95, 0.96, 0.98), roughness=0.40)
    net = make_mat("CageNet", (0.10, 0.12, 0.14), roughness=0.90, alpha=0.42)

    parts = []
    # Concrete throwing circle + white rim
    parts.append(add_cyl("Circle", 1.25, 0.04, (0, 0, 0.02), conc, verts=32))
    bpy.ops.mesh.primitive_torus_add(major_radius=1.25, minor_radius=0.032, major_segments=32, minor_segments=8, location=(0, 0, 0.045))
    tr = bpy.context.active_object
    tr.data.materials.append(rim)
    parts.append(tr)

    # 7 tall U-shaped stanchions around back arc (opening toward +X)
    angles = [math.radians(a) for a in (62, 102, 142, 180, 218, 258, 298)]
    rad = 3.6
    pole_h = 7.4
    for i, a in enumerate(angles):
        px = math.cos(a) * rad
        py = math.sin(a) * rad
        parts.append(add_cyl(f"Pole_{i}", 0.065, pole_h, (px, py, pole_h * 0.5), steel, verts=10))
        parts.append(add_cyl(f"Base_{i}", 0.16, 0.08, (px, py, 0.04), steel, verts=10))
        # Red safety pad on lower front side
        parts.append(add_box(f"Pad_{i}", (0.18, 0.18, 2.6), (px * 0.96, py * 0.96, 1.55), pad, rot=(0, 0, a)))

        if i < len(angles) - 1:
            a2 = angles[i + 1]
            x2, y2 = math.cos(a2) * rad, math.sin(a2) * rad
            mx, my = (px + x2) * 0.5, (py + y2) * 0.5
            seg_len = math.hypot(x2 - px, y2 - py)
            seg_ang = math.atan2(y2 - py, x2 - px)
            # Net panel between poles
            parts.append(add_box(f"Net_{i}", (seg_len, 0.025, pole_h - 0.5), (mx, my, pole_h * 0.5), net, rot=(0, 0, seg_ang)))
            # Top tie rail
            parts.append(add_box(f"TopRail_{i}", (seg_len, 0.055, 0.055), (mx, my, pole_h - 0.08), steel, rot=(0, 0, seg_ang)))

    return join_objects(parts, "ThrowingCage")


def render_review_sheet(objs):
    # Arrange props neatly in a row/grid for fast visual QA
    layout = [
        (-9.0, 0.0, 0.0),   # starting block
        (-7.0, 0.0, 0.0),   # lane speaker
        (-5.2, 0.0, 0.0),   # break cone
        (-1.2, 0.0, 0.0),   # water jump
        (6.8, -1.5, 0.0),   # long jump pit
        (6.8, 5.2, 0.0),    # pole vault venue
        (-1.5, 7.2, 0.0),   # throwing cage
    ]
    for o, loc in zip(objs, layout):
        o.location = loc

    # Ground plane
    floor_mat = make_mat("ReviewFloor", (0.20, 0.22, 0.26), roughness=0.92)
    bpy.ops.mesh.primitive_plane_add(size=42, location=(0, 2, -0.01))
    bpy.context.active_object.data.materials.append(floor_mat)

    bpy.ops.object.light_add(type="SUN", location=(12, -16, 18))
    sun = bpy.context.active_object
    sun.data.energy = 3.2
    sun.rotation_euler = (0.78, 0.15, 0.55)

    bpy.ops.object.light_add(type="AREA", location=(-10, -10, 8))
    fill = bpy.context.active_object
    fill.data.energy = 450.0
    fill.data.size = 10.0

    bpy.ops.object.camera_add(location=(0.0, -18.5, 11.5))
    cam = bpy.context.active_object
    cam.data.lens = 30
    target = Vector((0.0, 2.2, 1.0))
    direction = target - cam.location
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
    generate_track_textures()
    clear_scene()

    builders = [
        ("starting_block.glb", build_starting_block),
        ("lane_speaker.glb", build_lane_speaker),
        ("break_cone.glb", build_break_cone),
        ("water_jump.glb", build_water_jump),
        ("long_jump_pit.glb", build_long_jump_pit),
        ("pole_vault_venue.glb", build_pole_vault_venue),
        ("throwing_cage.glb", build_throwing_cage),
    ]

    objs = []
    manifest = {"schema_version": "1.0", "props": []}
    for filename, fn in builders:
        obj = fn()
        obj.location = (0, 0, 0)
        b_size = export_glb(obj, filename)
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        manifest["props"].append({
            "id": filename.replace(".glb", ""),
            "path": f"./models/aaa/track/{filename}",
            "tris": tris,
            "bytes": b_size,
        })
        print(f"[track] Exported {filename}: {tris} tris, {b_size} bytes")
        objs.append(obj)

    with open(os.path.join(OUT_GLB_DIR, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)

    render_review_sheet(objs)
    bpy.ops.wm.save_as_mainfile(filepath=SRC_BLEND)
    print(f"[track] Saved {SRC_BLEND} and rendered {RENDER_PATH}")


if __name__ == "__main__":
    main()
