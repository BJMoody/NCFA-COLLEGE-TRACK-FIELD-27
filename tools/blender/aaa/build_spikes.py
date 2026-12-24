"""
NCFA College Track & Field 27 — AAA 3D Track Spike Builder (Phase 1)
Builds 10 distinct, asymmetric Left & Right 3D spike models from real photo-verified
construction profiles and outsole pin layouts. Authoring last: 0.285m x 0.100m (estimate).

Original NCFA colorways & branding only — zero trademarked logos.
Outputs:
  - tools/blender/aaa/source/spikes/<id>.blend
  - public/models/aaa/spikes/<id>_lod{0,1,2}.glb
  - public/models/aaa/spikes/manifest.json
  - tools/blender/aaa/renders/spikes_review.png (side + outsole inspection sheet)
"""
import hashlib
import json
import math
import os
import struct
import zlib
import bpy
import bmesh
from mathutils import Vector, Matrix

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SRC_BLEND_DIR = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "source", "spikes")
OUT_GLB_DIR = os.path.join(PROJECT_ROOT, "public", "models", "aaa", "spikes")
OUT_TEX_DIR = os.path.join(PROJECT_ROOT, "public", "textures", "aaa", "spikes")
RENDER_DIR = os.path.join(PROJECT_ROOT, "tools", "blender", "aaa", "renders")
for d in (SRC_BLEND_DIR, OUT_GLB_DIR, OUT_TEX_DIR, RENDER_DIR):
    os.makedirs(d, exist_ok=True)


# ---------------------------------------------------------------------------
# Pure-Python PNG writer for crisp procedural knit & carbon-weave PBR maps
# ---------------------------------------------------------------------------
def write_png_rgb(path, width, height, rgb_bytes):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + rgb_bytes[y * width * 3:(y + 1) * width * 3] for y in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", zlib.compress(raw, 6)))
        f.write(chunk(b"IEND", b""))


def generate_shared_spike_textures():
    """Generate clean 512x512 tileable knit normal/roughness and carbon-weave maps."""
    sz = 512
    knit_n = bytearray(sz * sz * 3)
    knit_r = bytearray(sz * sz * 3)
    carb_a = bytearray(sz * sz * 3)
    carb_n = bytearray(sz * sz * 3)

    for y in range(sz):
        for x in range(sz):
            i = (y * sz + x) * 3
            # Athletic knit micro-diamond weave
            u = (x / 10.0) * math.pi * 2.0
            v = (y / 14.0) * math.pi * 2.0
            cell = math.sin(u) * math.cos(v)
            dx = math.cos(u) * math.cos(v) * 0.42
            dy = -math.sin(u) * math.sin(v) * 0.34
            # Perforation dimples every 32px
            px = (x % 32) - 16
            py = (y % 32) - 16
            pd = math.sqrt(px * px + py * py)
            if pd < 5.0:
                dx += (px / 5.0) * 0.25
                dy += (py / 5.0) * 0.25
            nx = max(-1.0, min(1.0, dx))
            ny = max(-1.0, min(1.0, dy))
            nz = math.sqrt(max(0.05, 1.0 - nx * nx - ny * ny))
            knit_n[i] = int((nx * 0.5 + 0.5) * 255)
            knit_n[i + 1] = int((ny * 0.5 + 0.5) * 255)
            knit_n[i + 2] = int((nz * 0.5 + 0.5) * 255)

            rv = int(max(132, min(204, 168 + cell * 22)))
            knit_r[i] = knit_r[i + 1] = knit_r[i + 2] = rv

            # 2x2 twill carbon composite weave
            cx = (x // 6) % 4
            cy = (y // 6) % 4
            twill = ((cx + cy) % 4) < 2
            shade = 42 if twill else 26
            fiber = math.sin((y if twill else x) * 1.1) * 8
            cv = int(max(16, min(68, shade + fiber)))
            carb_a[i] = cv
            carb_a[i + 1] = cv + 2
            carb_a[i + 2] = cv + 4
            cnx = 0.22 * math.cos(y * 1.1) if twill else 0.0
            cny = 0.0 if twill else 0.22 * math.cos(x * 1.1)
            cnz = math.sqrt(max(0.1, 1.0 - cnx * cnx - cny * cny))
            carb_n[i] = int((cnx * 0.5 + 0.5) * 255)
            carb_n[i + 1] = int((cny * 0.5 + 0.5) * 255)
            carb_n[i + 2] = int((cnz * 0.5 + 0.5) * 255)

    paths = {
        "knit_normal": os.path.join(OUT_TEX_DIR, "knit_normal.png"),
        "knit_rough": os.path.join(OUT_TEX_DIR, "knit_roughness.png"),
        "carbon_albedo": os.path.join(OUT_TEX_DIR, "carbon_albedo.png"),
        "carbon_normal": os.path.join(OUT_TEX_DIR, "carbon_normal.png"),
    }
    write_png_rgb(paths["knit_normal"], sz, sz, bytes(knit_n))
    write_png_rgb(paths["knit_rough"], sz, sz, bytes(knit_r))
    write_png_rgb(paths["carbon_albedo"], sz, sz, bytes(carb_a))
    write_png_rgb(paths["carbon_normal"], sz, sz, bytes(carb_n))
    return paths


# ---------------------------------------------------------------------------
# Photo-verified SKU configurations (10 distinct models, original NCFA palettes)
# Coordinates in shoe-local space (meters):
#   +Y = heel -> toe? Let's match athlete rig: -Y = forward (toe), +Y = heel, +Z = up
#   t_toe in [0 (heel) .. 1 (toe)] -> y = +0.115 - t_toe * 0.285
# ---------------------------------------------------------------------------
LAST_LEN = 0.285
HEEL_Y = 0.115

SPECS = [
    {
        "id": "maxfly2",
        "label": "Aero Max Sprint 2",
        "category": "sprint",
        "upper": (0.94, 0.95, 0.97),
        "accent": (0.09, 0.17, 0.34),
        "midsole": (0.92, 0.16, 0.50),
        "heel_foam": (0.96, 0.42, 0.22),
        "plate": (0.86, 0.24, 0.38),
        "pod": (0.14, 0.85, 0.94),
        "heel_h": 0.088, "fore_h": 0.026, "foam_h": 0.020, "toe_spring": 0.020,
        "heel_flare": 0.018, "has_pods": True, "plate_style": "full_aero",
        "laces_color": (0.95, 0.95, 0.96),
        "pin_count": 6,
        # Photo-verified: 2 toe, 2 wide mid, 2 rear wide, NO center pin
        "pins": [(0.92, -0.018), (0.92, 0.018), (0.76, -0.036), (0.76, 0.036), (0.58, -0.034), (0.58, 0.034)],
    },
    {
        "id": "victory2",
        "label": "Aero Mid Air 2",
        "category": "mid",
        "upper": (0.95, 0.96, 0.97),
        "accent": (0.14, 0.16, 0.18),
        "midsole": (0.07, 0.72, 0.62),
        "heel_foam": (0.06, 0.82, 0.52),
        "plate": (0.72, 0.86, 0.28),
        "pod": (0.18, 0.90, 0.84),
        "heel_h": 0.090, "fore_h": 0.028, "foam_h": 0.022, "toe_spring": 0.022,
        "heel_flare": 0.016, "has_pods": True, "plate_style": "full_aero",
        "laces_color": (0.92, 0.96, 0.95),
        "pin_count": 4,
        # Official Victory 2: 4 pins (1 front lateral, 2 wide mid, 1 rear medial)
        "pins": [(0.92, 0.012), (0.75, -0.036), (0.75, 0.036), (0.58, -0.026)],
    },
    {
        "id": "dragonfly2",
        "label": "Aero Distance 2 Elite",
        "category": "distance",
        "upper": (0.98, 0.56, 0.16),
        "accent": (0.16, 0.10, 0.36),
        "midsole": (0.86, 0.14, 0.42),
        "heel_foam": (0.90, 0.86, 0.76),
        "plate": (0.48, 0.76, 0.16),
        "pod": None,
        "heel_h": 0.088, "fore_h": 0.030, "foam_h": 0.026, "toe_spring": 0.024,
        "heel_flare": 0.014, "has_pods": False, "plate_style": "horseshoe",
        "laces_color": (0.99, 0.62, 0.20),
        "pin_count": 4,
        # Photo-verified: 4-pin wide rectangle around carbon window
        "pins": [(0.89, -0.026), (0.89, 0.026), (0.64, -0.032), (0.64, 0.032)],
    },
    {
        "id": "sp3",
        "label": "Tri-Stripe Strung SP3",
        "category": "sprint",
        "upper": (0.93, 0.94, 0.92),
        "accent": (0.10, 0.11, 0.13),
        "midsole": (0.90, 0.89, 0.84),
        "heel_foam": (0.84, 0.86, 0.88),
        "plate": (0.76, 0.48, 0.74),
        "pod": None,
        "heel_h": 0.076, "fore_h": 0.021, "foam_h": 0.014, "toe_spring": 0.018,
        "heel_flare": 0.008, "has_pods": False, "plate_style": "full_iridescent",
        "laces_color": (0.95, 0.95, 0.95),
        "pin_count": 6,
        # Photo-verified: 1 toe, 2 upper, 1 center, 2 rear
        "pins": [(0.93, 0.004), (0.81, -0.030), (0.81, 0.030), (0.70, 0.0), (0.60, -0.034), (0.60, 0.034)],
    },
    {
        "id": "sp4",
        "label": "Tri-Stripe Bridge SP4",
        "category": "sprint",
        "upper": (0.74, 0.96, 0.12),
        "accent": (0.10, 0.11, 0.13),
        "midsole": (0.72, 0.95, 0.10),
        "heel_foam": (0.72, 0.95, 0.10),
        "plate": (0.82, 0.88, 0.74),
        "pod": None,
        "heel_h": 0.082, "fore_h": 0.025, "foam_h": 0.022, "toe_spring": 0.023,
        "heel_flare": 0.012, "has_pods": False, "plate_style": "bridge_cutout",
        "laces_color": (0.76, 0.97, 0.16),
        "pin_count": 6,
        # Photo-verified SP4: 1 toe, 2 upper, 1 center, 2 rear
        "pins": [(0.93, 0.002), (0.81, -0.031), (0.81, 0.031), (0.70, 0.0), (0.60, -0.034), (0.60, 0.034)],
    },
    {
        "id": "ambition",
        "label": "Tri-Stripe Mid Ambition",
        "category": "mid",
        "upper": (0.72, 0.95, 0.12),
        "accent": (0.12, 0.12, 0.14),
        "midsole": (0.92, 0.90, 0.84),
        "heel_foam": (0.76, 0.96, 0.14),
        "plate": (0.96, 0.48, 0.42),
        "pod": None,
        "heel_h": 0.084, "fore_h": 0.027, "foam_h": 0.024, "toe_spring": 0.021,
        "heel_flare": 0.011, "has_pods": False, "plate_style": "split_heel",
        "laces_color": (0.78, 0.96, 0.16),
        "pin_count": 5,
        # Photo-verified Ambition: 5 asymmetric pins
        "pins": [(0.92, 0.006), (0.86, 0.030), (0.74, -0.032), (0.64, 0.030), (0.60, -0.028)],
    },
    {
        "id": "avanti",
        "label": "Tri-Stripe Rod Avanti",
        "category": "distance",
        "upper": (0.14, 0.80, 0.82),
        "accent": (0.96, 0.97, 0.98),
        "midsole": (0.94, 0.93, 0.88),
        "heel_foam": (0.94, 0.93, 0.88),
        "plate": (0.62, 0.96, 0.18),
        "pod": None,
        "heel_h": 0.090, "fore_h": 0.032, "foam_h": 0.028, "toe_spring": 0.024,
        "heel_flare": 0.010, "has_pods": False, "plate_style": "lattice_rods",
        "laces_color": (0.16, 0.84, 0.86),
        "pin_count": 6,
        # Photo-verified Avanti: 6 perimeter pins around lattice rods
        "pins": [(0.90, -0.024), (0.90, 0.024), (0.75, -0.036), (0.75, 0.036), (0.60, -0.032), (0.60, 0.032)],
    },
    {
        "id": "sdx",
        "label": "Velocity Carbon SD-X",
        "category": "sprint",
        "upper": (0.94, 0.42, 0.30),
        "accent": (0.09, 0.10, 0.12),
        "midsole": (0.95, 0.95, 0.96),
        "heel_foam": (0.95, 0.95, 0.96),
        "plate": (0.09, 0.10, 0.12),
        "pod": None,
        "heel_h": 0.080, "fore_h": 0.022, "foam_h": 0.016, "toe_spring": 0.020,
        "heel_flare": 0.015, "has_pods": False, "plate_style": "full_carbon",
        "laces_color": (0.12, 0.12, 0.14),
        "pin_count": 8,
        # Photo-verified SD-X: 8 pins
        "pins": [
            (0.92, -0.020), (0.92, 0.020),
            (0.79, -0.036), (0.79, 0.0), (0.79, 0.036),
            (0.67, -0.018), (0.67, 0.018),
            (0.57, -0.032),
        ],
    },
    {
        "id": "mdx",
        "label": "Velocity Carbon MD-X v3",
        "category": "mid",
        "upper": (0.80, 0.96, 0.14),
        "accent": (0.08, 0.09, 0.11),
        "midsole": (0.94, 0.93, 0.88),
        "heel_foam": (0.94, 0.93, 0.88),
        "plate": (0.10, 0.11, 0.13),
        "pod": None,
        "heel_h": 0.086, "fore_h": 0.028, "foam_h": 0.024, "toe_spring": 0.022,
        "heel_flare": 0.012, "has_pods": False, "plate_style": "carbon_spine",
        "laces_color": (0.12, 0.12, 0.14),
        "pin_count": 6,
        # Photo-verified MD-X v3: 6 removable pins
        "pins": [(0.91, -0.020), (0.91, 0.020), (0.77, -0.035), (0.77, 0.035), (0.60, -0.032), (0.60, 0.032)],
    },
    {
        "id": "ldx",
        "label": "Velocity Carbon LD-X v3",
        "category": "distance",
        "upper": (0.82, 0.95, 0.18),
        "accent": (0.10, 0.11, 0.13),
        "midsole": (0.95, 0.95, 0.93),
        "heel_foam": (0.95, 0.95, 0.93),
        "plate": (0.10, 0.11, 0.13),
        "pod": None,
        "heel_h": 0.090, "fore_h": 0.031, "foam_h": 0.027, "toe_spring": 0.024,
        "heel_flare": 0.011, "has_pods": False, "plate_style": "window_rim",
        "laces_color": (0.82, 0.96, 0.22),
        "pin_count": 4,
        # Official LD-X v3 UELRL8HK: 4 removable pins
        "pins": [(0.88, -0.028), (0.88, 0.028), (0.64, -0.033), (0.64, 0.033)],
    },
]


# ---------------------------------------------------------------------------
# Material helpers (glTF-safe Principled BSDF with real normal/roughness maps)
# ---------------------------------------------------------------------------
def load_image_once(path, non_color=False):
    name = os.path.basename(path)
    img = bpy.data.images.get(name)
    if img is None:
        img = bpy.data.images.load(path)
        img.name = name
    img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
    return img


def make_pbr_mat(name, base_rgb, roughness=0.6, metalness=0.0, coat=0.0,
                 normal_path=None, rough_path=None, albedo_path=None,
                 normal_strength=0.6, uv_scale=4.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Alpha" in bsdf.inputs and alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "OPAQUE"

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, 1.0)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    if albedo_path:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = load_image_once(albedo_path, non_color=False)
        nt.links.new(mapping.outputs["Vector"], t.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.65
        mix.inputs[6].default_value = (*base_rgb, 1.0)
        nt.links.new(t.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    if rough_path:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = load_image_once(rough_path, non_color=True)
        nt.links.new(mapping.outputs["Vector"], t.inputs["Vector"])
        nt.links.new(t.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_path:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = load_image_once(normal_path, non_color=True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(mapping.outputs["Vector"], t.inputs["Vector"])
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


# ---------------------------------------------------------------------------
# Parametric asymmetric shoe geometry builders
# ---------------------------------------------------------------------------
def foot_width_profile(t):
    """Returns (lateral_half_w, medial_half_w) at longitudinal parameter t in [0=heel..1=toe]."""
    # Natural asymmetric human foot silhouette: wider forefoot ball, tucked medial arch
    base = 0.032 + 0.020 * math.sin(min(1.0, t / 0.78) * math.pi * 0.88)
    if t > 0.72:
        u = (t - 0.72) / 0.28
        base *= math.sqrt(max(0.02, 1.0 - (u ** 1.85) * 0.96))
    arch_indent = 0.008 * math.exp(-((t - 0.36) / 0.14) ** 2)
    toe_bias = 0.007 * (t ** 2)
    lat = base + 0.003 * math.sin(t * math.pi)
    med = max(0.012, base - arch_indent + toe_bias * 0.45)
    return lat, med


def toe_rocker_z(t, toe_spring):
    if t < 0.58:
        return 0.0
    u = (t - 0.58) / 0.42
    return toe_spring * (u ** 2.15)


def heel_rocker_z(t):
    if t > 0.14:
        return 0.0
    u = (0.14 - t) / 0.14
    return 0.010 * (u ** 2.0)


def upper_height(t, spec):
    heel_h = spec["heel_h"]
    fore_h = spec["fore_h"]
    # Collar dip around ankle (t ~ 0.18..0.34), rounded Achilles heel lip (t < 0.06), instep peak around t ~ 0.44
    dip = -0.022 * math.exp(-((t - 0.22) / 0.095) ** 2)
    heel_round = -0.014 * ((max(0.0, 0.07 - t) / 0.07) ** 1.8)
    tongue_bump = 0.015 * math.exp(-((t - 0.42) / 0.09) ** 2)
    h = heel_h * (1.0 - t ** 1.12) + fore_h * (t ** 1.12) + dip + heel_round + tongue_bump
    if t > 0.86:
        u = (t - 0.86) / 0.14
        h *= max(0.28, math.sqrt(max(0.08, 1.0 - u * u * 0.88)))
    return max(0.014, h)


def build_single_shoe(spec, tex_paths, side_sign=1.0, prefix="L"):
    """Build one complete asymmetric track spike (side_sign=+1 left, -1 right)."""
    created = []
    foam_h = spec["foam_h"]
    toe_sp = spec["toe_spring"]

    mat_upper = make_pbr_mat(
        f"{prefix}_Upper", spec["upper"], roughness=0.62, metalness=0.0,
        normal_path=tex_paths["knit_normal"], rough_path=tex_paths["knit_rough"],
        normal_strength=0.65, uv_scale=3.5
    )
    mat_accent = make_pbr_mat(
        f"{prefix}_Accent", spec["accent"], roughness=0.40, metalness=0.04, coat=0.18
    )
    mat_foam = make_pbr_mat(
        f"{prefix}_Midsole", spec["midsole"], roughness=0.72, metalness=0.0
    )
    mat_heel = make_pbr_mat(
        f"{prefix}_HeelFoam", spec["heel_foam"], roughness=0.74, metalness=0.0
    )
    mat_plate = make_pbr_mat(
        f"{prefix}_CarbonPlate", spec["plate"], roughness=0.30, metalness=0.05, coat=0.30,
        albedo_path=tex_paths["carbon_albedo"], normal_path=tex_paths["carbon_normal"],
        normal_strength=0.5, uv_scale=4.0
    )
    mat_pin = make_pbr_mat(
        f"{prefix}_SpikePins", (0.78, 0.81, 0.85), roughness=0.24, metalness=0.96
    )
    mat_lace = make_pbr_mat(
        f"{prefix}_Laces", spec["laces_color"], roughness=0.80, metalness=0.0
    )

    # 1. Lofted asymmetric UPPER shell with ankle collar cutout & side UVs
    n_len = 28
    n_ring = 20
    bm = bmesh.new()
    rings = []
    for iy in range(n_len + 1):
        t = iy / n_len
        y = HEEL_Y - t * LAST_LEN
        lat_w, med_w = foot_width_profile(t)
        base_z = toe_rocker_z(t, toe_sp) + heel_rocker_z(t) + foam_h * (0.78 - 0.18 * t)
        h = upper_height(t, spec)
        ring = []
        for ir in range(n_ring):
            ang = (ir / n_ring) * math.pi * 2.0  # 0=+X, pi/2=+Z, pi=-X, 3pi/2=-Z
            ca, sa = math.cos(ang), math.sin(ang)
            half_w = lat_w if (ca * side_sign >= 0) else med_w
            x = ca * half_w * side_sign * (0.94 if sa > 0.3 else 1.0)
            if sa >= 0.0:
                z = base_z + (sa ** 0.82) * h
            else:
                z = base_z + sa * 0.004
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for iy in range(n_len):
        for ir in range(n_ring):
            jn = (ir + 1) % n_ring
            f = bm.faces.new((rings[iy][ir], rings[iy + 1][ir], rings[iy + 1][jn], rings[iy][jn]))
            f.smooth = True
            for lp in f.loops:
                co = lp.vert.co
                u = max(0.0, min(1.0, (HEEL_Y - co.y) / LAST_LEN))
                v = max(0.0, min(1.0, co.z / 0.11))
                lp[uv_layer].uv = (u, v)

    # Cap heel and toe cleanly
    bmesh.ops.contextual_create(bm, geom=rings[0])
    bmesh.ops.contextual_create(bm, geom=rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    upper_mesh = bpy.data.meshes.new(f"{prefix}_UpperMesh")
    bm.to_mesh(upper_mesh)
    bm.free()
    upper = bpy.data.objects.new(f"{prefix}_Upper", upper_mesh)
    bpy.context.scene.collection.objects.link(upper)
    upper.data.materials.append(mat_upper)
    created.append(upper)

    # 2. Lateral & Medial sculpted brand-original NCFA speed chevron stripes
    for s_mul in (-1.0, 1.0):
        c_data = bpy.data.curves.new(f"{prefix}_Stripe_{s_mul}", type="CURVE")
        c_data.dimensions = "3D"
        c_data.bevel_depth = 0.0026
        c_data.bevel_resolution = 2
        n_stripes = 3 if spec["id"] in ("sp3", "sp4", "ambition", "avanti") else 1
        for k in range(n_stripes):
            sp = c_data.splines.new("BEZIER")
            sp.bezier_points.add(2)
            y_shift = k * 0.024
            pts = []
            for idx, tt in enumerate((0.28 + y_shift / LAST_LEN, 0.48 + y_shift / LAST_LEN, 0.68 + y_shift / LAST_LEN)):
                tt = min(0.86, tt)
                lw, mw = foot_width_profile(tt)
                hw = lw if (s_mul * side_sign > 0) else mw
                base_u = toe_rocker_z(tt, toe_sp) + heel_rocker_z(tt) + foam_h * 0.82
                max_h = upper_height(tt, spec)
                rel_z = (0.014 if n_stripes == 1 else (0.008 + idx * 0.011))
                rel_z = min(rel_z, max_h * 0.58)
                taper = 0.99 - (rel_z / max(0.03, max_h)) * 0.16
                xx = s_mul * hw * taper
                yy = HEEL_Y - tt * LAST_LEN
                zz = base_u + rel_z
                pts.append((xx, yy, zz))
            for bp, p in zip(sp.bezier_points, pts):
                bp.co = Vector(p)
                bp.handle_left_type = "AUTO"
                bp.handle_right_type = "AUTO"
        s_obj = bpy.data.objects.new(f"{prefix}_StripeObj", c_data)
        bpy.context.scene.collection.objects.link(s_obj)
        bpy.ops.object.select_all(action="DESELECT")
        s_obj.select_set(True)
        bpy.context.view_layer.objects.active = s_obj
        bpy.ops.object.convert(target="MESH")
        so = bpy.context.active_object
        so.data.materials.append(mat_accent)
        created.append(so)

    # 3. Sculpted Foam Midsole + flared heel wedge
    bm = bmesh.new()
    m_rings = []
    for iy in range(n_len + 1):
        t = iy / n_len
        # Bridge cutout on SP4 skips middle section foam
        if spec["plate_style"] == "bridge_cutout" and 0.36 < t < 0.50:
            continue
        y = HEEL_Y - t * LAST_LEN + (spec["heel_flare"] * (1.0 - t / 0.16) if t < 0.16 else 0.0)
        lat_w, med_w = foot_width_profile(t)
        expand = 1.12 if t < 0.25 else 1.06
        bot_z = toe_rocker_z(t, toe_sp) + heel_rocker_z(t) + 0.007
        top_z = bot_z + foam_h * (1.15 - 0.55 * t)
        if spec["has_pods"] and t > 0.54:
            top_z = bot_z + foam_h * 0.38
        ring = []
        for ir in range(12):
            ang = (ir / 12.0) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            hw = (lat_w if (ca * side_sign >= 0) else med_w) * expand
            z = (top_z if sa >= 0 else bot_z) + sa * 0.0025
            ring.append(bm.verts.new((ca * hw * side_sign, y, z)))
        m_rings.append((t, ring))

    for i in range(len(m_rings) - 1):
        t0, r0 = m_rings[i]
        t1, r1 = m_rings[i + 1]
        if abs(t1 - t0) > 0.09:
            bmesh.ops.contextual_create(bm, geom=r0)
            bmesh.ops.contextual_create(bm, geom=r1)
            continue
        for ir in range(12):
            jn = (ir + 1) % 12
            f = bm.faces.new((r0[ir], r1[ir], r1[jn], r0[jn]))
            f.smooth = True
    bmesh.ops.contextual_create(bm, geom=m_rings[0][1])
    bmesh.ops.contextual_create(bm, geom=m_rings[-1][1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mid_mesh = bpy.data.meshes.new(f"{prefix}_MidsoleMesh")
    bm.to_mesh(mid_mesh)
    bm.free()
    midsole = bpy.data.objects.new(f"{prefix}_Midsole", mid_mesh)
    bpy.context.scene.collection.objects.link(midsole)
    midsole.data.materials.append(mat_foam)
    created.append(midsole)

    # 4. Sculpted Carbon / Pebax Outsole Spike Plate (per-SKU geometry)
    bm = bmesh.new()
    p_rings = []
    for iy in range(22):
        t = iy / 21.0
        y = HEEL_Y - t * LAST_LEN
        lat_w, med_w = foot_width_profile(t)
        scale_w = 0.85 if t < 0.45 else 1.05
        if spec["plate_style"] == "bridge_cutout" and 0.34 < t < 0.52:
            scale_w = 0.52
        elif spec["plate_style"] == "split_heel" and t < 0.14:
            scale_w = 0.72
        bot_z = toe_rocker_z(t, toe_sp) + heel_rocker_z(t) + 0.004
        thick = 0.0045
        ring = []
        for ir in range(10):
            ang = (ir / 10.0) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            hw = (lat_w if (ca * side_sign >= 0) else med_w) * scale_w
            ring.append(bm.verts.new((ca * hw * side_sign, y, bot_z + (thick if sa >= 0 else 0.0))))
        p_rings.append(ring)
    for iy in range(len(p_rings) - 1):
        for ir in range(10):
            jn = (ir + 1) % 10
            f = bm.faces.new((p_rings[iy][ir], p_rings[iy + 1][ir], p_rings[iy + 1][jn], p_rings[iy][jn]))
            f.smooth = True
    bmesh.ops.contextual_create(bm, geom=p_rings[0])
    bmesh.ops.contextual_create(bm, geom=p_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    plate_mesh = bpy.data.meshes.new(f"{prefix}_PlateMesh")
    bm.to_mesh(plate_mesh)
    bm.free()
    plate = bpy.data.objects.new(f"{prefix}_Plate", plate_mesh)
    bpy.context.scene.collection.objects.link(plate)
    plate.data.materials.append(mat_plate)
    created.append(plate)

    # 5. Dual Forefoot Translucent AirPod Chambers (Maxfly 2 & Victory 2)
    if spec["has_pods"]:
        mat_pod = make_pbr_mat(f"{prefix}_AirPod", spec["pod"], roughness=0.16, metalness=0.05, coat=0.75)
        for px in (-0.020, 0.020):
            py = HEEL_Y - 0.72 * LAST_LEN
            pz = toe_rocker_z(0.72, toe_sp) + 0.015
            bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=1.0, location=(px * side_sign, py, pz))
            pod = bpy.context.active_object
            pod.scale = (0.021, 0.044, 0.010)
            bpy.ops.object.transform_apply(scale=True)
            for poly in pod.data.polygons:
                poly.use_smooth = True
            pod.data.materials.append(mat_pod)
            created.append(pod)

    # 6. Exposed Lattice Energy Rods (Avanti)
    if spec["plate_style"] == "lattice_rods":
        mat_rod = make_pbr_mat(f"{prefix}_EnergyRod", (0.96, 0.88, 0.14), roughness=0.35, metalness=0.08, coat=0.25)
        for rx in (-0.012, 0.0, 0.012):
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.0028, depth=0.085, location=(rx * side_sign, HEEL_Y - 0.56 * LAST_LEN, 0.012))
            rod = bpy.context.active_object
            rod.rotation_euler = (math.pi / 2, 0.0, 0.15 * side_sign)
            bpy.ops.object.transform_apply(rotation=True)
            rod.data.materials.append(mat_rod)
            created.append(rod)

    # 7. Sleek Flat-Ribbon Bezier Crisscrossed Laces
    l_data = bpy.data.curves.new(f"{prefix}_Laces", type="CURVE")
    l_data.dimensions = "3D"
    l_data.bevel_depth = 0.0017
    l_data.bevel_resolution = 2
    for li in range(5):
        t0 = 0.34 + li * 0.055
        t1 = t0 + 0.042
        for swap in (1, -1):
            sp = l_data.splines.new("BEZIER")
            sp.bezier_points.add(1)
            y0 = HEEL_Y - t0 * LAST_LEN
            y1 = HEEL_Y - t1 * LAST_LEN
            z0 = upper_height(t0, spec) + toe_rocker_z(t0, toe_sp) + foam_h * 0.72 + 0.002
            z1 = upper_height(t1, spec) + toe_rocker_z(t1, toe_sp) + foam_h * 0.72 + 0.002
            w_l = 0.022 - li * 0.0018
            sp.bezier_points[0].co = Vector((swap * w_l, y0, z0))
            sp.bezier_points[1].co = Vector((-swap * w_l, y1, z1))
            for bp in sp.bezier_points:
                bp.handle_left_type = "AUTO"
                bp.handle_right_type = "AUTO"
    l_obj = bpy.data.objects.new(f"{prefix}_LacesObj", l_data)
    bpy.context.scene.collection.objects.link(l_obj)
    bpy.ops.object.select_all(action="DESELECT")
    l_obj.select_set(True)
    bpy.context.view_layer.objects.active = l_obj
    bpy.ops.object.convert(target="MESH")
    lo = bpy.context.active_object
    lo.data.materials.append(mat_lace)
    created.append(lo)

    # 8. Exact Photo-Verified Threaded Bosses + Metallic Pyramid Spike Pins
    for t_pin, x_off in spec["pins"]:
        px = x_off * side_sign
        py = HEEL_Y - t_pin * LAST_LEN
        pz = toe_rocker_z(t_pin, toe_sp) + 0.003
        # Plate receptacle boss
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.0068, depth=0.004, location=(px, py, pz + 0.002))
        boss = bpy.context.active_object
        boss.data.materials.append(mat_plate)
        created.append(boss)
        # Individual metallic pyramid pin
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.0036, radius2=0.0005, depth=0.0095, location=(px, py, pz - 0.0042))
        pin = bpy.context.active_object
        pin.rotation_euler = (math.pi, 0.0, 0.0)
        bpy.ops.object.transform_apply(rotation=True)
        pin.data.materials.append(mat_pin)
        created.append(pin)

    # Join all parts into one clean 2-material mesh object per foot (vertex-colored!)
    base = created[0]
    bpy.ops.object.select_all(action="DESELECT")
    for o in created:
        o.select_set(True)
    bpy.context.view_layer.objects.active = base
    bpy.ops.object.join()
    base.name = f"Spike_{prefix}_{spec['id']}"
    base.data.name = base.name
    for p in base.data.polygons:
        p.use_smooth = True

    # V3 Draw-Call Consolidation: bake each material's Base Color into COLOR_0 and collapse 7+ mats -> 2 mats!
    mesh = base.data
    orig_mats = list(mesh.materials)
    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    is_plate_slot = []
    slot_colors = []
    for m in orig_mats:
        mname = (m.name if m else "").lower()
        is_plate_slot.append(any(k in mname for k in ("carbonplate", "spikepins", "airpod", "energyrod", "accent")))
        rgb = (0.8, 0.8, 0.8)
        if m and m.node_tree:
            bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bc = bsdf.inputs["Base Color"].default_value
                rgb = (bc[0], bc[1], bc[2])
        slot_colors.append((rgb[0], rgb[1], rgb[2], 1.0))

    mat_upper_2 = bpy.data.materials.new(f"{prefix}_SpikeUpperMat")
    mat_upper_2.use_nodes = True
    nt_u = mat_upper_2.node_tree
    bsdf_u = next(n for n in nt_u.nodes if n.type == "BSDF_PRINCIPLED")
    vc_u = nt_u.nodes.new("ShaderNodeVertexColor"); vc_u.layer_name = "Col"
    nt_u.links.new(vc_u.outputs["Color"], bsdf_u.inputs["Base Color"])
    bsdf_u.inputs["Roughness"].default_value = 0.65
    tn_u = nt_u.nodes.new("ShaderNodeTexImage"); tn_u.image = load_image_once(tex_paths["knit_normal"], non_color=True)
    nm_u = nt_u.nodes.new("ShaderNodeNormalMap"); nm_u.inputs["Strength"].default_value = 0.55
    nt_u.links.new(tn_u.outputs["Color"], nm_u.inputs["Color"])
    nt_u.links.new(nm_u.outputs["Normal"], bsdf_u.inputs["Normal"])

    mat_plate_2 = bpy.data.materials.new(f"{prefix}_SpikePlateMat")
    mat_plate_2.use_nodes = True
    nt_p = mat_plate_2.node_tree
    bsdf_p = next(n for n in nt_p.nodes if n.type == "BSDF_PRINCIPLED")
    vc_p = nt_p.nodes.new("ShaderNodeVertexColor"); vc_p.layer_name = "Col"
    nt_p.links.new(vc_p.outputs["Color"], bsdf_p.inputs["Base Color"])
    bsdf_p.inputs["Roughness"].default_value = 0.28
    bsdf_p.inputs["Metallic"].default_value = 0.20
    if "Coat Weight" in bsdf_p.inputs:
        bsdf_p.inputs["Coat Weight"].default_value = 0.35
    tn_p = nt_p.nodes.new("ShaderNodeTexImage"); tn_p.image = load_image_once(tex_paths["carbon_normal"], non_color=True)
    nm_p = nt_p.nodes.new("ShaderNodeNormalMap"); nm_p.inputs["Strength"].default_value = 0.40
    nt_p.links.new(tn_p.outputs["Color"], nm_p.inputs["Color"])
    nt_p.links.new(nm_p.outputs["Normal"], bsdf_p.inputs["Normal"])

    # Remember target material slots BEFORE clearing (mesh.materials.clear() resets poly.material_index -> 0!)
    target_indices = [1 if (p.material_index < len(is_plate_slot) and is_plate_slot[p.material_index]) else 0 for p in mesh.polygons]
    for poly in mesh.polygons:
        mi = poly.material_index
        rgba = slot_colors[mi] if mi < len(slot_colors) else (0.8, 0.8, 0.8, 1.0)
        for li in poly.loop_indices:
            col_attr.data[li].color = rgba

    mesh.materials.clear()
    mesh.materials.append(mat_upper_2)
    mesh.materials.append(mat_plate_2)
    for poly, ti in zip(mesh.polygons, target_indices):
        poly.material_index = ti
    return base


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(65536)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def build_all():
    tex_paths = generate_shared_spike_textures()
    manifest = {
        "schema_version": "1.0",
        "authoring_last_m": {"length": LAST_LEN, "width": 0.100, "status": "estimated_authoring_scale"},
        "models": [],
    }
    review_entries = []

    for spec in SPECS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.unit_settings.system = "METRIC"
        bpy.context.scene.unit_settings.scale_length = 1.0

        left = build_single_shoe(spec, tex_paths, side_sign=1.0, prefix="L")
        right = build_single_shoe(spec, tex_paths, side_sign=-1.0, prefix="R")
        # Save source .blend centered at origin (side by side for inspection)
        left.location = (0.075, 0.0, 0.0)
        right.location = (-0.075, 0.0, 0.0)
        blend_path = os.path.join(SRC_BLEND_DIR, f"{spec['id']}.blend")
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)

        # Export LOD0, LOD1, LOD2 (pair centered at origin, L at +0.075, R at -0.075 -> runtime attaches each child by name)
        lod_info = {}
        for lod_idx, ratio in [(0, 1.0), (1, 0.45), (2, 0.18)]:
            # Duplicate cleanly for non-destructive decimation
            if ratio < 1.0:
                bpy.ops.object.select_all(action="DESELECT")
                for o in (left, right):
                    mod = o.modifiers.new(f"LOD{lod_idx}", "DECIMATE")
                    mod.ratio = ratio
                    o.select_set(True)
                    bpy.context.view_layer.objects.active = o
                    bpy.ops.object.modifier_apply(modifier=mod.name)

            glb_path = os.path.join(OUT_GLB_DIR, f"{spec['id']}_lod{lod_idx}.glb")
            bpy.ops.object.select_all(action="DESELECT")
            left.select_set(True)
            right.select_set(True)
            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format="GLB",
                use_selection=True,
                export_yup=True,
                export_apply=True,
                export_materials="EXPORT",
            )
            lod_info[f"lod{lod_idx}"] = {
                "path": f"./models/aaa/spikes/{spec['id']}_lod{lod_idx}.glb",
                "tris_per_shoe": tri_count(left),
                "bytes": os.path.getsize(glb_path),
                "sha256": sha256_file(glb_path),
            }
            # Reload clean source before next LOD
            if lod_idx < 2:
                bpy.ops.wm.open_mainfile(filepath=blend_path)
                left = bpy.data.objects[f"Spike_L_{spec['id']}"]
                right = bpy.data.objects[f"Spike_R_{spec['id']}"]

        manifest["models"].append({
            "id": spec["id"],
            "label": spec["label"],
            "category": spec["category"],
            "pin_count_per_shoe": spec["pin_count"],
            "plate_style": spec["plate_style"],
            "has_pods": spec["has_pods"],
            "source_blend": f"tools/blender/aaa/source/spikes/{spec['id']}.blend",
            "lods": lod_info,
        })
        print(f"BUILT SPIKE: {spec['id']} | pins={spec['pin_count']} | lod0={lod_info['lod0']['tris_per_shoe']} tris/shoe | lod2={lod_info['lod2']['tris_per_shoe']}")
        review_entries.append(spec["id"])

    manifest_path = os.path.join(OUT_GLB_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    # Render single 5x2 contact sheet showing Side Profile (top row) and Outsole Bottom (bottom row)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.light = "STUDIO"
    scene.world = bpy.data.worlds.new("W")
    scene.world.color = (0.14, 0.17, 0.21)

    for idx, sid in enumerate(review_entries):
        col = idx % 5
        row = idx // 5
        px = (col - 2.0) * 0.36
        # Top half: side profile
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_GLB_DIR, f"{sid}_lod0.glb"))
        objs = [o for o in bpy.context.selected_objects if o.type == "MESH"]
        # Keep Left shoe for side view, Right shoe flipped upside-down directly underneath for sole view!
        l_obj = next((o for o in objs if "_L_" in o.name), objs[0])
        r_obj = next((o for o in objs if "_R_" in o.name), objs[-1])
        l_obj.rotation_mode = "XYZ"
        r_obj.rotation_mode = "XYZ"
        l_obj.location = (px, 0.0, 0.22 - row * 0.36)
        l_obj.rotation_euler = (0.0, 0.0, math.pi / 2)
        r_obj.location = (px, 0.0, 0.05 - row * 0.36)
        r_obj.rotation_euler = (0.0, math.pi / 2, math.pi / 2)

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.95
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (0.0, -2.5, 0.04)
    cam.rotation_euler = (math.pi / 2, 0.0, 0.0)
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 760
    scene.render.filepath = os.path.join(RENDER_DIR, "spikes_review.png")
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED: {scene.render.filepath}")


if __name__ == "__main__":
    build_all()
