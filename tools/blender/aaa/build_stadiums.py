"""
NCFA College Track & Field 27 — Phase 5: 4 Modular Stadiums & Shared PBR Trims
Generates:
  - Seamless 1K architectural PBR maps in public/textures/aaa/stadium/:
      {concrete,brick,timber,limestone,steel}_{albedo,normal,roughness}.png
  - Modular stadium GLBs in public/models/aaa/stadium/:
      grandstand_bay_lod0.glb, grandstand_bay_lod1.glb,
      floodlight_tower.glb, scoreboard_truss.glb, photo_finish_booth.glb,
      hayward_canopy_bay.glb, hayward_tower.glb,
      franklin_brick_bay.glb, franklin_tower.glb,
      sanford_truss_bay.glb, austin_colonnade_bay.glb, austin_tower.glb
  - Editable source: tools/blender/aaa/source/stadiums.blend
  - Inspection render: tools/blender/aaa/renders/stadiums_review.png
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
OUT_TEX_DIR = os.path.join(PROJECT_ROOT, "public", "textures", "aaa", "stadium")
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa", "stadium")
SRC_BLEND = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "source", "stadiums.blend")
RENDER_PATH = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "renders", "stadiums_review.png")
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


def tileable_fbm(sz, octaves=(4, 8, 16, 32, 64), weights=(0.32, 0.24, 0.19, 0.14, 0.11), seed=7):
    rng = np.random.default_rng(seed)
    out = np.zeros((sz, sz), dtype=np.float32)
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) / sz
    for freq, w in zip(octaves, weights):
        grid = rng.random((freq, freq), dtype=np.float32)
        fx, fy = xx * freq, yy * freq
        x0 = np.floor(fx).astype(np.int32) % freq
        y0 = np.floor(fy).astype(np.int32) % freq
        x1, y1 = (x0 + 1) % freq, (y0 + 1) % freq
        tx, ty = fx - np.floor(fx), fy - np.floor(fy)
        ux = tx * tx * (3.0 - 2.0 * tx)
        uy = ty * ty * (3.0 - 2.0 * ty)
        val = (
            grid[y0, x0] * (1 - ux) * (1 - uy)
            + grid[y0, x1] * ux * (1 - uy)
            + grid[y1, x0] * (1 - ux) * uy
            + grid[y1, x1] * ux * uy
        )
        out += val * w
    out -= out.min()
    return out / max(1e-6, out.max())


def height_to_normal(hmap, strength=3.0):
    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * strength
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * strength
    nx, ny, nz = -dx, dy, np.ones_like(hmap)
    inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.clip(np.stack([nx * inv_l * 0.5 + 0.5, ny * inv_l * 0.5 + 0.5, nz * inv_l * 0.5 + 0.5], axis=-1) * 255.0, 0, 255).astype(np.uint8)


def save_pbr(prefix, albedo_f, hmap, rough_f, n_strength=3.0):
    write_png_rgb(os.path.join(OUT_TEX_DIR, f"{prefix}_albedo.png"), np.clip(albedo_f * 255.0, 0, 255).astype(np.uint8))
    write_png_rgb(os.path.join(OUT_TEX_DIR, f"{prefix}_normal.png"), height_to_normal(hmap, n_strength))
    r_rgb = np.stack([rough_f, rough_f, rough_f], axis=-1)
    write_png_rgb(os.path.join(OUT_TEX_DIR, f"{prefix}_roughness.png"), np.clip(r_rgb * 255.0, 0, 255).astype(np.uint8))


def generate_stadium_textures():
    sz = 1024
    print("[stadium] Generating 1K architectural PBR trim textures...")
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) / sz

    # 1. Board-formed Concrete (neutral-light so Three.js venue tint works cleanly)
    n1 = tileable_fbm(sz, (4, 12, 32, 96), (0.35, 0.25, 0.22, 0.18), seed=11)
    seam_x = (np.abs((xx * 4.0) % 1.0 - 0.5) > 0.492).astype(np.float32)
    seam_y = (np.abs((yy * 8.0) % 1.0 - 0.5) > 0.488).astype(np.float32)
    seam = np.maximum(seam_x, seam_y)
    conc_h = np.clip(n1 * 0.72 + 0.28 - seam * 0.35, 0.0, 1.0)
    conc_l = np.clip(0.76 + n1 * 0.16 - seam * 0.18, 0.42, 0.96)
    save_pbr("concrete", np.stack([conc_l, conc_l, conc_l * 0.99], axis=-1), conc_h, np.clip(0.84 + (1 - n1) * 0.12, 0.72, 0.98), 2.8)

    # 2. Classic Running-Bond Red Brick
    rows_b, cols_b = 16.0, 6.0
    ry = yy * rows_b
    row_i = np.floor(ry).astype(np.int32)
    rx = xx * cols_b + (row_i % 2) * 0.5
    col_i = np.floor(rx).astype(np.int32)
    fy_b, fx_b = ry % 1.0, rx % 1.0
    mortar = ((fy_b < 0.10) | (fx_b < 0.045)).astype(np.float32)
    rng = np.random.default_rng(22)
    brick_var = rng.uniform(-0.08, 0.09, (int(rows_b) + 2, int(cols_b) + 2)).astype(np.float32)
    bv = brick_var[row_i % int(rows_b), col_i % int(cols_b)]
    n2 = tileable_fbm(sz, (8, 24, 64), (0.4, 0.35, 0.25), seed=23)
    br_r = np.where(mortar > 0.5, 0.70, np.clip(0.54 + bv + (n2 - 0.5) * 0.14, 0.32, 0.74))
    br_g = np.where(mortar > 0.5, 0.67, np.clip(0.22 + bv * 0.5 + (n2 - 0.5) * 0.07, 0.12, 0.36))
    br_b = np.where(mortar > 0.5, 0.63, np.clip(0.17 + bv * 0.4 + (n2 - 0.5) * 0.05, 0.08, 0.28))
    br_h = np.where(mortar > 0.5, 0.15, np.clip(0.70 + n2 * 0.25, 0.5, 1.0))
    save_pbr("brick", np.stack([br_r, br_g, br_b], axis=-1), br_h, np.where(mortar > 0.5, 0.94, np.clip(0.80 + (1 - n2) * 0.14, 0.70, 0.96)), 4.2)

    # 3. Glulam Douglas-Fir Timber
    n3 = tileable_fbm(sz, (4, 16, 48), (0.45, 0.32, 0.23), seed=33)
    rings = np.sin((yy * 28.0 + n3 * 4.5) * math.pi * 2.0) * 0.5 + 0.5
    lam_seam = (np.abs((yy * 10.0) % 1.0 - 0.5) > 0.490).astype(np.float32)
    tm_r = np.clip(0.62 + rings * 0.16 - lam_seam * 0.18 + (n3 - 0.5) * 0.08, 0.32, 0.85)
    tm_g = np.clip(0.41 + rings * 0.12 - lam_seam * 0.14 + (n3 - 0.5) * 0.06, 0.20, 0.62)
    tm_b = np.clip(0.20 + rings * 0.07 - lam_seam * 0.09 + (n3 - 0.5) * 0.04, 0.08, 0.34)
    save_pbr("timber", np.stack([tm_r, tm_g, tm_b], axis=-1), np.clip(0.55 + rings * 0.35 - lam_seam * 0.35, 0.0, 1.0), np.clip(0.48 + (1 - rings) * 0.18, 0.40, 0.72), 2.4)

    # 4. Dressed Ashlar Limestone
    lr_y, lr_x = yy * 8.0, xx * 4.0
    li_r = np.floor(lr_y).astype(np.int32)
    lr_x = lr_x + (li_r % 2) * 0.5
    lm_joint = (((lr_y % 1.0) < 0.03) | ((lr_x % 1.0) < 0.02)).astype(np.float32)
    n4 = tileable_fbm(sz, (6, 18, 54), (0.4, 0.35, 0.25), seed=44)
    ls_r = np.clip(0.84 + (n4 - 0.5) * 0.10 - lm_joint * 0.20, 0.50, 0.94)
    ls_g = np.clip(0.80 + (n4 - 0.5) * 0.10 - lm_joint * 0.20, 0.46, 0.90)
    ls_b = np.clip(0.71 + (n4 - 0.5) * 0.09 - lm_joint * 0.18, 0.40, 0.82)
    save_pbr("limestone", np.stack([ls_r, ls_g, ls_b], axis=-1), np.clip(0.72 + n4 * 0.22 - lm_joint * 0.45, 0.0, 1.0), np.clip(0.80 + (1 - n4) * 0.14, 0.70, 0.96), 3.0)

    # 5. Galvanized Brushed Structural Steel
    n5 = tileable_fbm(sz, (8, 32, 128), (0.35, 0.35, 0.30), seed=55)
    brush = np.sin(yy * 400.0 + n5 * 2.0) * 0.04
    st_l = np.clip(0.62 + (n5 - 0.5) * 0.16 + brush, 0.40, 0.82)
    save_pbr("steel", np.stack([st_l * 0.98, st_l, st_l * 1.03], axis=-1), np.clip(0.5 + n5 * 0.3 + brush * 2.0, 0.0, 1.0), np.clip(0.30 + (1 - n5) * 0.18, 0.20, 0.55), 1.8)


# ---------------------------------------------------------------------------
# Blender Helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.5, metallic=0.0, emission=None, emission_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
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
        mod.segments = 1
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.materials.append(mat)
    return o


def add_cyl(name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=12):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def add_beam(name, p0, p1, radius, mat, verts=8):
    v0, v1 = Vector(p0), Vector(p1)
    dv = v1 - v0
    mid = (v0 + v1) * 0.5
    o = add_cyl(name, radius, radius, dv.length, mid, mat, verts=verts)
    o.rotation_euler = dv.to_track_quat("Z", "Y").to_euler()
    return o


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
# Modular Stadium Assets (Z-up in Blender -> Y-up in glTF; front faces -Y/+Y)
# Note: in game Three.js, main stand starts at z=13 going +Z; faces -Z.
# ---------------------------------------------------------------------------
def build_grandstand_bay(lod=0):
    conc = make_mat("StandConcrete", (0.55, 0.57, 0.59), roughness=0.90)
    rail = make_mat("StandRail", (0.76, 0.79, 0.83), roughness=0.32, metallic=0.86)
    dark = make_mat("StandDark", (0.14, 0.16, 0.19), roughness=0.75)

    parts = []
    width = 10.0
    rows = 28 if lod == 0 else 14
    d_step = 0.85 if lod == 0 else 1.70
    h_step = 0.42 if lod == 0 else 0.84
    start_z = 0.8
    for r in range(rows):
        y = r * d_step + d_step * 0.5
        z = start_z + (r + 1) * h_step
        parts.append(add_box(f"Tread_{r}", (width, d_step + 0.04, h_step + 0.04), (0, y, z - h_step * 0.5), conc))
    # Rear structural wall + slab
    parts.append(add_box("BackWall", (width, 0.8, start_z + rows * h_step), (0, rows * d_step, (start_z + rows * h_step) * 0.5), conc))
    if lod == 0:
        # Center aisle handrails every bay
        for r in range(0, rows, 4):
            y0 = r * d_step + 0.2
            z0 = start_z + (r + 1) * h_step + 0.45
            y1 = min(rows, r + 4) * d_step + 0.2
            z1 = start_z + (min(rows, r + 4) + 1) * h_step + 0.45
            parts.append(add_beam(f"Rail_{r}", (0, y0, z0), (0, y1, z1), 0.032, rail, verts=6))
            parts.append(add_cyl(f"RPost_{r}", 0.025, 0.025, 0.9, (0, y0, z0 - 0.45), rail, verts=6))
        # Recessed vomitory tunnel frame at mid-tier
        parts.append(add_box("Vomitory", (2.4, 0.4, 2.3), (0, 12.0, 7.6), dark))
    return join_objects(parts, f"GrandstandBay_LOD{lod}")


def build_floodlight_tower():
    steel = make_mat("TowerSteel", (0.58, 0.62, 0.67), roughness=0.34, metallic=0.86)
    housing = make_mat("PodHousing", (0.34, 0.37, 0.41), roughness=0.38, metallic=0.72)
    lens = make_mat("PodLens", (0.95, 0.97, 1.0), roughness=0.14, emission=(0.90, 0.95, 1.0), emission_strength=1.5)

    parts = []
    h = 38.0
    # 4 tapered lattice legs + X cross-braces
    levels = 8
    def corner(lv, sx, sy):
        t = lv / levels
        hw = 1.25 * (1.0 - 0.48 * t)
        return (sx * hw, sy * hw, t * h)

    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(add_beam(f"Leg_{sx}_{sy}", corner(0, sx, sy), corner(levels, sx, sy), 0.14, steel, verts=8))
    for lv in range(levels):
        for (a, b) in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            p0 = corner(lv, *a)
            p1 = corner(lv, *b)
            q0 = corner(lv + 1, *a)
            q1 = corner(lv + 1, *b)
            parts.append(add_beam("H", q0, q1, 0.065, steel, verts=6))
            parts.append(add_beam("D1", p0, q1, 0.052, steel, verts=6))
            parts.append(add_beam("D2", p1, q0, 0.052, steel, verts=6))

    # Base concrete pedestal
    parts.append(add_box("Pedestal", (3.2, 3.2, 1.6), (0, 0, 0.8), make_mat("PedConc", (0.58, 0.60, 0.62), roughness=0.90)))
    # Top catwalk platform
    parts.append(add_box("Catwalk", (9.6, 1.8, 0.22), (0, 0.2, h), steel))
    parts.append(add_box("RackBar", (9.4, 0.25, 3.2), (0, -0.3, h + 1.8), steel))
    # 4-row x 2-col finned LED stadium pod banks (facing -Y toward pitch)
    for row in range(3):
        for col in range(6):
            px = -3.75 + col * 1.50
            pz = h + 0.65 + row * 1.05
            parts.append(add_box(f"Pod_{row}_{col}", (1.18, 0.38, 0.56), (px, -0.55, pz), housing, rot=(0.24, 0, 0), bevel=0.04))
            parts.append(add_box(f"Lens_{row}_{col}", (1.06, 0.08, 0.44), (px, -0.74, pz - 0.04), lens, rot=(0.24, 0, 0)))

    return join_objects(parts, "FloodlightTower")


def build_scoreboard_truss():
    steel = make_mat("SBSteel", (0.20, 0.23, 0.27), roughness=0.40, metallic=0.82)
    accent = make_mat("SBTrim", (0.85, 0.68, 0.14), roughness=0.36, metallic=0.4)

    parts = []
    # Twin H-columns framing a 26m x 12m live screen canvas centered at (0, 0, 14)
    for sx in (-10.0, 10.0):
        parts.append(add_box("Col", (1.2, 1.4, 21.0), (sx, 0, 10.5), steel))
        parts.append(add_box("ColBase", (2.4, 2.6, 0.9), (sx, 0, 0.45), steel))
    # Perimeter truss box frame around the 26x12m canvas opening
    parts.append(add_box("TopBeam", (28.2, 1.7, 1.25), (0, 0, 20.6), steel))
    parts.append(add_box("BotBeam", (28.2, 1.7, 1.15), (0, 0, 7.4), steel))
    parts.append(add_box("SideL", (1.1, 1.7, 14.2), (-13.55, 0, 14.0), steel))
    parts.append(add_box("SideR", (1.1, 1.7, 14.2), (13.55, 0, 14.0), steel))
    parts.append(add_box("CrownTrim", (28.4, 1.8, 0.35), (0, 0, 21.35), accent))
    # Rear catwalk beams
    for z in (10.5, 14.0, 17.5):
        parts.append(add_box(f"Cat_{z}", (26.0, 0.7, 0.18), (0, 1.0, z), steel))
    return join_objects(parts, "ScoreboardTruss")


def build_photo_finish_booth():
    steel = make_mat("PFSteel", (0.20, 0.23, 0.28), roughness=0.38, metallic=0.82)
    glass = make_mat("PFGlass", (0.14, 0.24, 0.34), roughness=0.08, metallic=0.25, alpha=0.72)
    white = make_mat("PFWhite", (0.90, 0.92, 0.94), roughness=0.45)

    parts = []
    # Elevated timing tower base + cantilevered booth facing -Y
    parts.append(add_box("Base", (2.6, 1.8, 3.0), (0, 0, 1.5), steel))
    parts.append(add_box("Deck", (4.4, 2.6, 0.25), (0, -0.3, 3.12), white))
    parts.append(add_box("BoothBack", (4.2, 0.3, 2.4), (0, 0.85, 4.45), white))
    parts.append(add_box("Roof", (4.8, 3.4, 0.28), (0, -0.5, 5.75), white, bevel=0.05))
    parts.append(add_box("FrontGlass", (4.0, 0.1, 1.8), (0, -1.25, 4.45), glass))
    # Twin telephoto slit-scan cameras mounted at center line
    for cx in (-0.45, 0.45):
        parts.append(add_cyl(f"Lens_{cx}", 0.12, 0.14, 0.85, (cx, -1.65, 3.75), steel, rot=(math.pi / 2, 0, 0), verts=12))
        parts.append(add_box(f"Body_{cx}", (0.32, 0.42, 0.30), (cx, -1.15, 3.75), steel))
    return join_objects(parts, "PhotoFinishBooth")


def build_hayward_canopy_bay():
    """10m wide bay of sweeping glulam timber ribs + translucent polycarbonate canopy."""
    timber = make_mat("HayTimber", (0.66, 0.42, 0.20), roughness=0.52)
    poly = make_mat("HayCanopy", (0.92, 0.94, 0.96), roughness=0.40, alpha=0.82)
    steel = make_mat("HaySteel", (0.76, 0.79, 0.83), roughness=0.32, metallic=0.82)

    parts = []
    # Two curved glulam ribs spaced 5m apart across a 10m bay (spanning y=13..37.5 in world -> local y=-12..12.5)
    def rib_pt(t):
        y = 12.5 - t * 24.5
        z = 12.5 + 12.6 * math.sin(t * math.pi * 0.82) + 2.8 * t
        return Vector((0.0, y, z))

    segs = 14
    for rx in (-2.5, 2.5):
        # Back vertical column grounding the rib
        parts.append(add_box(f"Col_{rx}", (0.68, 0.85, 13.0), (rx, 12.5, 6.5), timber, bevel=0.05))
        for i in range(segs):
            p0 = rib_pt(i / segs)
            p1 = rib_pt((i + 1) / segs)
            p0.x = rx
            p1.x = rx
            parts.append(add_beam(f"Rib_{rx}_{i}", p0, p1, 0.38, timber, verts=8))

    # Purlins & translucent canopy panels spanning the 10m bay
    for i in range(segs):
        t0, t1 = i / segs, (i + 1) / segs
        p0, p1 = rib_pt(t0), rib_pt(t1)
        mid = (p0 + p1) * 0.5
        dv = p1 - p0
        ang = math.atan2(dv.z, dv.y)
        parts.append(add_box(f"Panel_{i}", (10.05, dv.length + 0.08, 0.14), (0, mid.y, mid.z + 0.42), poly, rot=(ang, 0, 0)))
        if i % 3 == 0:
            parts.append(add_box(f"Purlin_{i}", (10.05, 0.22, 0.24), (0, p0.y, p0.z + 0.18), steel, rot=(ang, 0, 0)))
    return join_objects(parts, "HaywardCanopyBay")


def build_hayward_tower():
    timber = make_mat("HTTimber", (0.66, 0.42, 0.20), roughness=0.52)
    glass = make_mat("HTGlass", (0.14, 0.25, 0.34), roughness=0.10, metallic=0.35, alpha=0.84)
    crown = make_mat("HTCrown", (0.95, 0.94, 0.90), roughness=0.42)
    glow = make_mat("HTGlow", (1.0, 0.88, 0.52), roughness=0.25, emission=(1.0, 0.85, 0.45), emission_strength=2.2)

    parts = []
    parts.append(add_cyl("Core", 7.0, 4.5, 52.0, (0, 0, 26.0), glass, verts=24))
    for k in range(16):
        base_a = (k / 16.0) * math.pi * 2.0
        for s in range(10):
            t0, t1 = s / 10.0, (s + 1) / 10.0
            r0, r1 = 7.3 - 2.7 * t0, 7.3 - 2.7 * t1
            a0, a1 = base_a + t0 * 1.15, base_a + t1 * 1.15
            p0 = (math.cos(a0) * r0, math.sin(a0) * r0, t0 * 52.0)
            p1 = (math.cos(a1) * r1, math.sin(a1) * r1, t1 * 52.0)
            parts.append(add_beam(f"Fin_{k}_{s}", p0, p1, 0.29, timber, verts=6))

    bpy.ops.mesh.primitive_torus_add(major_radius=5.0, minor_radius=0.45, major_segments=32, minor_segments=10, location=(0, 0, 51.5))
    c_obj = bpy.context.active_object
    c_obj.data.materials.append(crown)
    parts.append(c_obj)
    bpy.ops.mesh.primitive_torus_add(major_radius=5.15, minor_radius=0.24, major_segments=32, minor_segments=8, location=(0, 0, 52.1))
    g_obj = bpy.context.active_object
    g_obj.data.materials.append(glow)
    parts.append(g_obj)
    return join_objects(parts, "HaywardTower")


def build_franklin_brick_bay():
    brick = make_mat("FrBrick", (0.50, 0.20, 0.16), roughness=0.88)
    lime = make_mat("FrLimestone", (0.84, 0.80, 0.72), roughness=0.82)
    glass = make_mat("FrGlass", (0.14, 0.22, 0.30), roughness=0.12, metallic=0.28)
    steel = make_mat("FrRail", (0.12, 0.14, 0.18), roughness=0.45, metallic=0.75)

    parts = []
    # Upper arched brick wall bay (10m wide)
    parts.append(add_box("WallTop", (10.0, 1.4, 2.6), (0, 0, 21.8), brick))
    parts.append(add_box("WallLow", (10.0, 1.4, 3.0), (0, 0, 14.0), brick))
    for px in (-4.2, 4.2):
        parts.append(add_box(f"Pilaster_{px}", (1.6, 1.85, 11.2), (px, 0, 17.8), brick))
        parts.append(add_box(f"Trim_{px}", (1.85, 2.05, 0.55), (px, 0, 23.3), lime))
    parts.append(add_box("Cornice", (10.1, 2.1, 0.85), (0, 0, 23.4), lime))
    parts.append(add_box("Sill", (6.8, 1.9, 0.45), (0, 0, 15.6), lime))
    parts.append(add_box("Window", (6.2, 0.25, 5.2), (0, 0.35, 18.2), glass))
    # Upper crenellated parapet + walkway steel rail
    parts.append(add_box("Balustrade", (10.0, 0.15, 1.05), (0, -0.75, 24.3), steel))
    return join_objects(parts, "FranklinBrickBay")


def build_franklin_tower():
    brick = make_mat("FTBrick", (0.50, 0.20, 0.16), roughness=0.88)
    lime = make_mat("FTLime", (0.84, 0.80, 0.72), roughness=0.82)
    slate = make_mat("FTSlate", (0.16, 0.19, 0.24), roughness=0.58)
    clock = make_mat("FTClock", (0.94, 0.92, 0.82), roughness=0.35, emission=(0.95, 0.90, 0.72), emission_strength=0.6)

    parts = []
    parts.append(add_box("Body", (10.0, 10.0, 44.0), (0, 0, 22.0), brick, bevel=0.1))
    for z in (14.0, 28.0, 43.2):
        parts.append(add_box(f"Belt_{z}", (10.6, 10.6, 1.1), (0, 0, z), lime))
    # Clock faces
    for rx, ry, rot in ((0, -5.06, (math.pi / 2, 0, 0)), (-5.06, 0, (math.pi / 2, 0, math.pi / 2))):
        parts.append(add_cyl("Clock", 2.2, 2.2, 0.2, (rx, ry, 36.0), clock, rot=rot, verts=20))
    # Pitched spire roof
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=8.0, radius2=0.2, depth=13.0, location=(0, 0, 50.5), rotation=(0, 0, math.pi / 4))
    spire = bpy.context.active_object
    spire.data.materials.append(slate)
    parts.append(spire)
    return join_objects(parts, "FranklinTower")


def build_sanford_truss_bay():
    steel = make_mat("SanSteel", (0.15, 0.17, 0.21), roughness=0.40, metallic=0.82)
    crimson = make_mat("SanCrimson", (0.62, 0.08, 0.13), roughness=0.52, metallic=0.22)
    deck = make_mat("SanDeck", (0.10, 0.12, 0.16), roughness=0.48, metallic=0.35)

    parts = []
    parts.append(add_box("RoofDeck", (10.05, 24.0, 1.0), (0, 0, 23.0), deck))
    parts.append(add_box("Fascia", (10.05, 0.65, 1.35), (0, -12.1, 22.8), crimson))
    for rx in (-4.7, 4.7):
        parts.append(add_box(f"Col_{rx}", (0.85, 1.15, 23.2), (rx, 11.4, 11.6), steel))
        parts.append(add_beam(f"ChordT_{rx}", (rx, 11.4, 22.3), (rx, -11.8, 22.3), 0.24, crimson))
        parts.append(add_beam(f"ChordB_{rx}", (rx, 11.4, 20.6), (rx, -11.8, 21.8), 0.22, crimson))
        for k in range(5):
            y0 = 11.4 - k * 4.6
            y1 = y0 - 4.6
            parts.append(add_beam(f"Web_{rx}_{k}", (rx, y0, 20.7 + k * 0.22), (rx, y1, 22.3), 0.11, steel, verts=6))
    return join_objects(parts, "SanfordTrussBay")


def build_austin_colonnade_bay():
    lime = make_mat("AusLime", (0.85, 0.81, 0.72), roughness=0.80)
    orange = make_mat("AusOrange", (0.76, 0.34, 0.10), roughness=0.48, metallic=0.14)
    white_s = make_mat("AusWhite", (0.91, 0.93, 0.95), roughness=0.38, metallic=0.52)

    parts = []
    parts.append(add_box("Roof", (10.05, 25.0, 0.85), (0, 0, 23.8), white_s))
    parts.append(add_box("Trim", (10.05, 0.75, 1.1), (0, -12.6, 23.7), orange))
    for rx in (-4.0, 4.0):
        parts.append(add_box(f"Col_{rx}", (1.15, 1.45, 23.5), (rx, 11.8, 11.75), lime, bevel=0.05))
        parts.append(add_box(f"Cap_{rx}", (1.55, 1.75, 0.8), (rx, 11.8, 23.1), lime))
        parts.append(add_beam(f"Rib_{rx}", (rx, 11.8, 23.2), (rx, -12.3, 23.2), 0.22, white_s))
    return join_objects(parts, "AustinColonnadeBay")


def build_austin_tower():
    lime = make_mat("ATLime", (0.85, 0.81, 0.72), roughness=0.80)
    orange = make_mat("ATOrange", (0.76, 0.34, 0.10), roughness=0.45, metallic=0.12)
    glow = make_mat("ATGlow", (1.0, 0.76, 0.42), roughness=0.30, emission=(1.0, 0.72, 0.34), emission_strength=1.5)

    parts = []
    parts.append(add_box("Base", (9.2, 9.2, 16.0), (0, 0, 8.0), lime, bevel=0.1))
    parts.append(add_box("Shaft", (7.6, 7.6, 30.0), (0, 0, 31.0), lime, bevel=0.1))
    parts.append(add_box("Crown", (7.8, 7.8, 7.2), (0, 0, 49.6), orange, bevel=0.08))
    parts.append(add_box("TopCap", (5.8, 5.8, 3.0), (0, 0, 54.7), lime))
    parts.append(add_box("Band", (8.0, 8.0, 0.8), (0, 0, 46.2), glow))
    return join_objects(parts, "AustinTower")


def render_review(objs):
    # Lay out showcase across X axis
    positions = [
        (-52, 0, 0), (-38, 0, 0), (-22, 0, 0), (4, 0, 0), (26, 0, 0),
        (-48, 34, 0), (-26, 38, 0), (-6, 34, 0), (14, 38, 0),
        (34, 34, 0), (52, 34, 0), (70, 38, 0),
    ]
    for o, p in zip(objs, positions):
        o.location = p

    bpy.ops.mesh.primitive_plane_add(size=220, location=(10, 20, -0.05))
    bpy.context.active_object.data.materials.append(make_mat("Floor", (0.20, 0.22, 0.26), roughness=0.92))

    bpy.ops.object.light_add(type="SUN", location=(30, -40, 65))
    sun = bpy.context.active_object
    sun.data.energy = 3.2
    sun.rotation_euler = (0.72, 0.15, 0.45)

    bpy.ops.object.camera_add(location=(10.0, -78.0, 36.0))
    cam = bpy.context.active_object
    cam.data.lens = 24
    direction = Vector((8.0, 16.0, 14.0)) - cam.location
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
    generate_stadium_textures()
    clear_scene()

    builders = [
        ("grandstand_bay_lod0.glb", lambda: build_grandstand_bay(0)),
        ("grandstand_bay_lod1.glb", lambda: build_grandstand_bay(1)),
        ("floodlight_tower.glb", build_floodlight_tower),
        ("scoreboard_truss.glb", build_scoreboard_truss),
        ("photo_finish_booth.glb", build_photo_finish_booth),
        ("hayward_canopy_bay.glb", build_hayward_canopy_bay),
        ("hayward_tower.glb", build_hayward_tower),
        ("franklin_brick_bay.glb", build_franklin_brick_bay),
        ("franklin_tower.glb", build_franklin_tower),
        ("sanford_truss_bay.glb", build_sanford_truss_bay),
        ("austin_colonnade_bay.glb", build_austin_colonnade_bay),
        ("austin_tower.glb", build_austin_tower),
    ]

    objs = []
    manifest = {"schema_version": "1.0", "modules": []}
    for filename, fn in builders:
        obj = fn()
        obj.location = (0, 0, 0)
        b_size = export_glb(obj, filename)
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        manifest["modules"].append({
            "id": filename.replace(".glb", ""),
            "path": f"./models/aaa/stadium/{filename}",
            "tris": tris,
            "bytes": b_size,
        })
        print(f"[stadium] Exported {filename}: {tris} tris, {b_size} bytes")
        objs.append(obj)

    with open(os.path.join(OUT_GLB_DIR, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)

    render_review(objs)
    bpy.ops.wm.save_as_mainfile(filepath=SRC_BLEND)
    print(f"[stadium] Saved {SRC_BLEND} and rendered {RENDER_PATH}")


if __name__ == "__main__":
    main()
