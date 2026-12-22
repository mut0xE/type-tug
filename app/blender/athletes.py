"""
Renders the arena athletes as transparent sprite frames (Cycles, shadow catcher).

    blender -b --factory-startup -P blender/athletes.py -- --out /tmp/frames [--team a] [--pose pull] [--test]

Each athlete is a set of rigid parts (helmet, torso, limb segments, skates)
placed every frame from a small 2D pose solver: the body stays in the XZ plane
facing +X, hands and feet are IK targets. One PNG per frame; pack_sprites.py
turns them into sheets plus a metadata JSON for the web arena.
"""

import bpy, bmesh, math, sys, json, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT = arg("--out", "/tmp/tug-frames")
TEAMS = [arg("--team")] if arg("--team") else ["a", "b"]
POSES = [arg("--pose")] if arg("--pose") else ["pull", "idle", "cheer", "slump"]
TEST = "--test" in argv
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- dimensions
THIGH, SHIN = 0.46, 0.44
UPPER, FORE = 0.32, 0.30
TORSO = 0.58
ANKLE_Z = 0.10
ROPE_Z = 1.0
FRAME_W, FRAME_H = 2.0, 2.8  # world units covered by one frame
PX_PER_UNIT = 200
FEET_FROM_LEFT, FEET_FROM_BOTTOM = 1.15, 0.22
FRAMES = {"pull": 16, "idle": 16, "cheer": 12, "slump": 12}

TEAM_COLORS = {
    "a": dict(suit=(0.02, 0.07, 0.42), suit2=(0.012, 0.035, 0.22), neon=(0.1, 0.6, 1.0), ridge=(0.03, 0.12, 0.6)),
    "b": dict(suit=(0.5, 0.02, 0.03), suit2=(0.26, 0.01, 0.015), neon=(1.0, 0.32, 0.04), ridge=(0.6, 0.04, 0.04)),
}

# ---------------------------------------------------------------- scene setup
scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

scene.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = "GPU"
except Exception as e:  # CPU fallback
    print("GPU setup failed:", e)
scene.cycles.samples = 24 if TEST else 64
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = int(FRAME_W * PX_PER_UNIT)
scene.render.resolution_y = int(FRAME_H * PX_PER_UNIT)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = -0.35

world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.03, 0.04, 0.09, 1)
bg.inputs["Strength"].default_value = 0.6


def mat(name, color, rough=0.4, metal=0.0, coat=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.08
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


# ---------------------------------------------------------------- mesh helpers
def lathe(name, profile, seg=28, sx=1.0, sy=1.0):
    """Revolve (radius, z) points around Z."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = [bm.verts.new((r * math.cos(2 * math.pi * i / seg) * sx, r * math.sin(2 * math.pi * i / seg) * sy, z)) for i in range(seg)]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            try:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def capsule_profile(r1, r2, length, n=8):
    """Tapered capsule from z=0 down to z=-length."""
    pts = []
    for i in range(n + 1):  # top cap
        a = math.pi / 2 - (math.pi / 2) * i / n
        pts.append((r1 * math.cos(a), r1 * math.sin(a)))
    for i in range(n + 1):  # bottom cap
        a = -(math.pi / 2) * i / n
        pts.append((r2 * math.cos(a), -length + r2 * math.sin(a)))
    return pts


def sphere(name, r, loc=(0, 0, 0), scale=(1, 1, 1), m=None, parent=None):
    prof = [(r * math.cos(a), r * math.sin(a)) for a in [math.pi / 2 - math.pi * i / 16 for i in range(17)]]
    o = lathe(name, prof)
    o.location = loc
    o.scale = scale
    if m:
        o.data.materials.append(m)
    if parent:
        o.parent = parent
    return o


def torus(name, R, r, m, rot=(0, 0, 0), loc=(0, 0, 0), scale=(1, 1, 1), parent=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=48, minor_segments=12)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = rot
    o.location = loc
    o.scale = scale
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    if parent:
        o.parent = parent
    return o


def box(name, size, loc, m, bevel=0.02, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    o.location = loc
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mod = o.modifiers.new("bevel", "BEVEL")
    mod.width = bevel
    mod.segments = 4
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    if parent:
        o.parent = parent
    return o


def cyl(name, r, depth, loc, m, rot=(math.pi / 2, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=24)
    o = bpy.context.active_object
    o.name = name
    o.location = loc
    o.rotation_euler = rot
    mod = o.modifiers.new("bevel", "BEVEL")
    mod.width = 0.006
    mod.segments = 2
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    if parent:
        o.parent = parent
    return o


# ---------------------------------------------------------------- athlete
def build(team):
    c = TEAM_COLORS[team]
    M = dict(
        suit=mat("suit", c["suit"], rough=0.42, coat=0.6),
        suit2=mat("suit2", c["suit2"], rough=0.5, coat=0.3),
        carbon=mat("carbon", (0.018, 0.02, 0.026), rough=0.35, coat=0.4),
        helmet=mat("helmet", (0.86, 0.87, 0.9), rough=0.18, coat=1.0),
        visor=mat("visor", (0.16, 0.12, 0.07), rough=0.06, metal=1.0, coat=1.0),
        trim=mat("trim", (1.0, 0.74, 0.3), rough=0.2, metal=1.0),
        ridge=mat("ridge", c["ridge"], rough=0.3, coat=0.8),
        neon=mat("neon", c["neon"], rough=0.3, emit=c["neon"], strength=9.0),
        glove=mat("glove", (0.9, 0.9, 0.92), rough=0.55),
        steel=mat("steel", (0.6, 0.62, 0.66), rough=0.25, metal=1.0),
    )
    P = {}

    # torso: origin at neck, pointing down to the pelvis
    torso = lathe(
        "torso",
        [(0.0, 0.05), (0.09, 0.045), (0.17, -0.03), (0.21, -0.15), (0.195, -0.3), (0.155, -0.42), (0.17, -0.53), (0.12, -0.63), (0.0, -0.66)],
        sx=0.8,
    )
    torso.data.materials.append(M["suit"])
    torus("belt", 0.152, 0.014, M["neon"], loc=(0, 0, -0.43), scale=(0.74, 1, 1), parent=torso)
    torus("collar", 0.09, 0.03, M["carbon"], loc=(0, 0, 0.02), parent=torso)
    # chest plate + side stripe
    sphere("chest", 0.17, loc=(0.035, 0, -0.17), scale=(0.62, 1.04, 0.9), m=M["suit2"], parent=torso)
    stripe = lathe("stripe", capsule_profile(0.016, 0.016, 0.34), seg=12)
    stripe.data.materials.append(M["neon"])
    stripe.parent = torso
    stripe.location = (0.02, -0.178, -0.08)
    P["torso"] = torso

    # helmet: origin at neck, built upward, faces +X
    head = sphere("helmet", 0.165, loc=(0, 0, 0), scale=(1, 1, 1), m=M["helmet"])
    head.data.transform(Matrix.Translation((0, 0, 0.19)) @ Matrix.Diagonal((1.08, 0.98, 1.0, 1)))
    head.scale = (1, 1, 1)
    sphere("visor", 0.165, loc=(0.045, 0, 0.175), scale=(0.88, 1.0, 0.6), m=M["visor"], parent=head)
    torus("ridge", 0.17, 0.02, M["ridge"], rot=(math.pi / 2, 0, 0), loc=(-0.005, 0, 0.19), scale=(1.06, 1, 1.0), parent=head)
    torus("ridge-neon", 0.172, 0.007, M["neon"], rot=(math.pi / 2, 0, 0), loc=(-0.005, -0.024, 0.19), scale=(1.06, 1, 1.0), parent=head)
    cyl("neck", 0.065, 0.1, (0, 0, 0.03), M["carbon"], rot=(0, 0, 0), parent=head)
    torus("visor-trim", 0.152, 0.008, M["trim"], rot=(0, math.radians(90), 0), loc=(0.065, 0, 0.175), scale=(0.62, 1.03, 1), parent=head)
    sphere("chin", 0.1, loc=(0.1, 0, 0.07), scale=(0.75, 1.0, 0.55), m=M["helmet"], parent=head)
    P["head"] = head

    for side, dy in (("near", -1), ("far", 1)):
        suit = M["suit"] if side == "near" else M["suit2"]
        ua = lathe(f"uarm_{side}", capsule_profile(0.085, 0.072, UPPER))
        ua.data.materials.append(suit)
        sphere(f"pad_{side}", 0.11, loc=(0, 0, 0.0), scale=(1, 1, 0.92), m=M["suit"], parent=ua)
        torus(f"cuffu_{side}", 0.074, 0.008, M["neon"], loc=(0, 0, -UPPER + 0.02), parent=ua)
        fa = lathe(f"farm_{side}", capsule_profile(0.072, 0.062, FORE))
        fa.data.materials.append(M["carbon"])
        glove = sphere(f"glove_{side}", 0.08, scale=(1.1, 1, 1), m=M["glove"])
        th = lathe(f"thigh_{side}", capsule_profile(0.1, 0.075, THIGH))
        th.data.materials.append(suit)
        st = lathe(f"tstripe_{side}", capsule_profile(0.012, 0.012, THIGH - 0.12), seg=10)
        st.data.materials.append(M["neon"])
        st.parent = th
        st.location = (0.0, -0.086, -0.06)
        sh = lathe(f"shin_{side}", capsule_profile(0.08, 0.068, SHIN))
        sh.data.materials.append(M["suit2"])
        cyl(f"boottop_{side}", 0.078, 0.16, (0, 0, -SHIN + 0.08), M["carbon"], rot=(0, 0, 0), parent=sh)
        sphere(f"knee_{side}", 0.085, loc=(0.02, 0, 0), scale=(1, 1, 0.9), m=M["suit"], parent=sh)
        # skate: origin at the ankle
        sk = box(f"boot_{side}", (0.3, 0.12, 0.11), (0.04, 0, -0.015), M["carbon"], bevel=0.04)
        box(f"cuff_{side}", (0.16, 0.13, 0.05), (-0.03, 0, 0.045), M["suit"], bevel=0.02, parent=sk)
        box(f"rail_{side}", (0.32, 0.03, 0.025), (0.04, 0, -0.065), M["steel"], bevel=0.008, parent=sk)
        for i, wx in enumerate((-0.07, 0.01, 0.09, 0.17)):
            cyl(f"wheel_{side}{i}", 0.03, 0.028, (wx - 0.01, 0, -0.07), M["neon"], parent=sk)
        P[side] = dict(ua=ua, fa=fa, glove=glove, th=th, sh=sh, sk=sk, dy=dy * 0.11, ady=dy * 0.2)
    return P


# ---------------------------------------------------------------- pose solver (2D, XZ)
def down_angle(d):
    return math.atan2(-d[0], -d[1])


def ik(root, target, a, b, prefer):
    dx, dz = target[0] - root[0], target[1] - root[1]
    d = max(abs(a - b) + 1e-4, min(a + b - 1e-4, math.hypot(dx, dz)))
    base = math.atan2(dz, dx)
    A = math.acos(max(-1, min(1, (a * a + d * d - b * b) / (2 * a * d))))
    best = None
    for sgn in (1, -1):
        ang = base + sgn * A
        mid = (root[0] + a * math.cos(ang), root[1] + a * math.sin(ang))
        score = prefer(mid)
        if best is None or score > best[0]:
            best = (score, mid)
    mid = best[1]
    # clamp the end to reach if the target is out of range
    ux, uz = target[0] - mid[0], target[1] - mid[1]
    L = math.hypot(ux, uz) or 1
    end = (mid[0] + ux / L * b, mid[1] + uz / L * b)
    return mid, end


def pose(name, t):
    """Joint targets for one frame. t in [0, 1)."""
    s = math.sin(2 * math.pi * t)
    c2 = math.cos(2 * math.pi * t)
    if name == "pull":
        lean = math.radians(28 + 6 * s)
        pelvis = (-0.22 - 0.05 * s, 0.7 + 0.025 * c2)
        hands = {"near": (0.1, ROPE_Z), "far": (-0.06, ROPE_Z)}
        feet = {"near": (0.42, ANKLE_Z), "far": (-0.02, ANKLE_Z)}
        foot_tilt = {"near": math.radians(-14), "far": 0}
        head_tilt = -lean * 0.75 + math.radians(4)
        lift = 0
    elif name == "idle":
        lean = math.radians(9 + 1.5 * s)
        pelvis = (-0.04, 0.93 + 0.012 * s)
        hands = {"near": (0.32, ROPE_Z), "far": (0.17, ROPE_Z)}
        feet = {"near": (0.2, ANKLE_Z), "far": (-0.18, ANKLE_Z)}
        foot_tilt = {"near": 0, "far": 0}
        head_tilt = math.radians(-6 + 2 * s)
        lift = 0
    elif name == "cheer":
        j = abs(math.sin(math.pi * t))
        lift = 0.24 * j
        crouch = 0.1 * (1 - j) ** 2
        lean = math.radians(-4 + 3 * s)
        pelvis = (0.0, 0.97 - crouch + lift)
        pump = 0.08 * math.sin(2 * math.pi * t)
        hands = {"near": (0.42, 2.05 + lift + pump), "far": (-0.38, 2.0 + lift - pump)}
        feet = {"near": (0.16, ANKLE_Z + lift * 0.85), "far": (-0.14, ANKLE_Z + lift * 0.7)}
        foot_tilt = {"near": math.radians(10 * j), "far": math.radians(-8 * j)}
        head_tilt = math.radians(-18)
    else:  # slump
        lean = math.radians(-24 - 3 * s)  # forward (toward +X)
        pelvis = (0.02, 0.86 + 0.01 * s)
        hands = {"near": (0.36, 0.72 + 0.015 * s), "far": (0.24, 0.7 + 0.015 * s)}
        feet = {"near": (0.22, ANKLE_Z), "far": (-0.12, ANKLE_Z)}
        foot_tilt = {"near": 0, "far": 0}
        head_tilt = math.radians(34 + 3 * s)
        lift = 0
    # lean > 0 tips the torso back (toward -X)
    neck = (pelvis[0] - TORSO * math.sin(lean), pelvis[1] + TORSO * math.cos(lean))
    return dict(pelvis=pelvis, neck=neck, hands=hands, feet=feet, foot_tilt=foot_tilt, head_tilt=head_tilt)


def apply(P, name, t):
    q = pose(name, t)
    px, pz = q["pelvis"]
    nx, nz = q["neck"]
    torso_d = (px - nx, pz - nz)
    P["torso"].location = (nx, 0, nz)
    P["torso"].rotation_euler = (0, down_angle(torso_d), 0)
    tilt = math.atan2(nx - px, nz - pz)
    P["head"].location = (nx, 0, nz)
    P["head"].rotation_euler = (0, tilt + q["head_tilt"], 0)
    # shoulders sit a little below the neck along the spine
    ux, uz = (px - nx) / TORSO, (pz - nz) / TORSO
    sh = (nx + ux * 0.09, nz + uz * 0.09)
    for side in ("near", "far"):
        L = P[side]
        hand = q["hands"][side]
        elbow, h = ik(sh, hand, UPPER, FORE, prefer=lambda m: -m[1] - 0.6 * m[0])  # elbows low and back
        L["ua"].location = (sh[0], L["ady"], sh[1])
        L["ua"].rotation_euler = (0, down_angle((elbow[0] - sh[0], elbow[1] - sh[1])), 0)
        L["fa"].location = (elbow[0], L["ady"], elbow[1])
        L["fa"].rotation_euler = (0, down_angle((h[0] - elbow[0], h[1] - elbow[1])), 0)
        L["glove"].location = (h[0], L["ady"] * 0.9, h[1])
        hip = (px, pz - 0.04)
        foot = q["feet"][side]
        knee, a = ik(hip, foot, THIGH, SHIN, prefer=lambda m: m[0])  # knees forward
        L["th"].location = (hip[0], L["dy"], hip[1])
        L["th"].rotation_euler = (0, down_angle((knee[0] - hip[0], knee[1] - hip[1])), 0)
        L["sh"].location = (knee[0], L["dy"], knee[1])
        L["sh"].rotation_euler = (0, down_angle((a[0] - knee[0], a[1] - knee[1])), 0)
        L["sk"].location = (a[0], L["dy"], a[1])
        L["sk"].rotation_euler = (0, q["foot_tilt"][side], 0)


# ---------------------------------------------------------------- camera, lights, catcher
def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


PITCH, YAW = math.radians(9.5), math.radians(18)
cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = FRAME_H
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
# put world origin at (FEET_FROM_LEFT, FEET_FROM_BOTTOM) of the frame via lens shift
dist = 20
cam.location = (dist * math.sin(YAW) * math.cos(PITCH), -dist * math.cos(YAW) * math.cos(PITCH), dist * math.sin(PITCH))
look_at(cam, (0, 0, 0))
cam_data.shift_x = (FRAME_W / 2 - FEET_FROM_LEFT) / FRAME_H
cam_data.shift_y = (FRAME_H / 2 - FEET_FROM_BOTTOM) / FRAME_H
cam_data.clip_end = 100


def area(name, loc, target, energy, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ld.color = color
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    look_at(lo, target)


area("key", (1.5, -3.0, 5.0), (0, 0, 1.0), 900, 3.0, (1.0, 0.96, 0.9))
area("top", (0, 0, 6), (0, 0, 0), 500, 4.0)
area("rimL", (-3.5, 3.0, 2.6), (0, 0, 1.1), 700, 1.5, (0.55, 0.7, 1.0))
area("rimR", (3.5, 3.0, 2.6), (0, 0, 1.1), 700, 1.5, (1.0, 0.65, 0.5))
area("fill", (0.5, -4, 0.6), (0, 0, 1.0), 120, 3.0, (0.7, 0.75, 1.0))

bpy.ops.mesh.primitive_plane_add(size=30)
floor = bpy.context.active_object
floor.is_shadow_catcher = True


# ---------------------------------------------------------------- render
def proj(p):
    from bpy_extras.object_utils import world_to_camera_view

    v = world_to_camera_view(scene, cam, Vector(p))
    return (v.x * scene.render.resolution_x, (1 - v.y) * scene.render.resolution_y)


meta = {"frameW": scene.render.resolution_x, "frameH": scene.render.resolution_y, "pxPerUnit": PX_PER_UNIT, "poses": {}}
for team in TEAMS:
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o is not floor:
            bpy.data.objects.remove(o, do_unlink=True)
    P = build(team)
    for name in POSES:
        n = FRAMES[name] if not TEST else 1
        q = pose(name, 0)
        hx = (q["hands"]["near"][0] + q["hands"]["far"][0]) / 2
        meta["poses"][name] = {
            "frames": FRAMES[name],
            "anchor": proj((0, 0, 0)),
            "hand": proj((hx, 0, ROPE_Z)),
        }
        for f in range(n):
            apply(P, name, f / FRAMES[name])
            path = os.path.join(OUT, f"{team}_{name}_{f:02d}.png")
            if os.path.exists(path) and not TEST:
                continue  # resume an interrupted run
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)

with open(os.path.join(OUT, "meta.json"), "w") as fh:
    json.dump(meta, fh, indent=1)
print("DONE", OUT)
