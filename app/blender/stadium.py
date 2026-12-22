"""
Renders the arena backdrop plate: a night stadium with a glossy court, LED
boards, a crowd in the stands and floodlights in haze.

    blender -b --factory-startup -P blender/stadium.py -- --out /tmp/stadium.png [--test]

The camera is level with lens shift so the court's character line (y = 0)
maps linearly to the web arena: 1 world unit = 75 viewBox px, x = 0 at
viewBox 600, feet (z = 0) at viewBox y 400, in a 1200 x 440 frame.
"""

import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = argv[argv.index("--out") + 1] if "--out" in argv else "/tmp/stadium.png"
TEST = "--test" in argv
random.seed(7)

VB_W, VB_H, K = 1200, 440, 75  # viewBox and px per world unit
SCALE = 1 if TEST else 2
LINE_X = 170 / K  # A/B lines, matches SHIFT_MAX in the web arena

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
except Exception as e:
    print("GPU setup failed:", e)
scene.cycles.samples = 32 if TEST else 160
scene.cycles.use_denoising = True
scene.cycles.volume_bounces = 1
scene.render.resolution_x = VB_W * SCALE
scene.render.resolution_y = VB_H * SCALE
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = -0.6

world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.01, 0.013, 0.03, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0


def mat(name, color, rough=0.5, metal=0.0, coat=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.05
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


def emission(name, color, strength):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color, 1)
    e.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(e.outputs[0], out.inputs[0])
    return m


def gradient_emission(name, stops, strength, axis_min, axis_max):
    """Emission colour ramp along world X."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = axis_min
    mr.inputs["From Max"].default_value = axis_max
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (*stops[0][1], 1)
    cr.elements[1].position, cr.elements[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        el = cr.elements.new(pos)
        el.color = (*col, 1)
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], e.inputs["Color"])
    nt.links.new(e.outputs[0], out.inputs[0])
    return m


def box(name, size, loc, m, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    if bevel:
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        b = o.modifiers.new("b", "BEVEL")
        b.width = bevel
        b.segments = 3
    o.data.materials.append(m)
    return o


def plane(name, x0, x1, y0, y1, z, m):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


# ---------------------------------------------------------------- camera
D = 14.22
CAM_Z = 2.6
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 32
cam_data.sensor_fit = "HORIZONTAL"
cam_data.sensor_width = 36
visible_w = 36 / 32 * D  # world units across at the character plane (16)
center_z = (VB_H / 2 - (VB_H - 400)) / K  # z at image centre on the plane
cam_data.shift_y = (center_z - CAM_Z) / visible_w
cam_data.clip_end = 400
cam_data.dof.use_dof = True
cam_data.dof.focus_distance = D
cam_data.dof.aperture_fstop = 0.9
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
cam.location = (0, -D, CAM_Z)
cam.rotation_euler = (math.radians(90), 0, 0)
scene.camera = cam

# ---------------------------------------------------------------- floor + court
floor_m = mat("floor", (0.012, 0.014, 0.024), rough=0.3, coat=0.3)
plane("floor", -80, 80, -40, 80, 0, floor_m)

court_a = mat("courtA", (0.02, 0.05, 0.2), rough=0.42, coat=0.25)
court_b = mat("courtB", (0.22, 0.025, 0.03), rough=0.42, coat=0.25)
zone_a = mat("zoneA", (0.03, 0.12, 0.6), rough=0.2, coat=1.0, emit=(0.05, 0.25, 1.0), strength=0.25)
zone_b = mat("zoneB", (0.6, 0.06, 0.04), rough=0.2, coat=1.0, emit=(1.0, 0.2, 0.05), strength=0.25)
Y0, Y1 = -2.6, 4.2
plane("courtA", -6.2, 0, Y0, Y1, 0.002, court_a)
plane("courtB", 0, 6.2, Y0, Y1, 0.002, court_b)
plane("zoneA", -7.6, -6.2, Y0, Y1, 0.003, zone_a)
plane("zoneB", 6.2, 7.6, Y0, Y1, 0.003, zone_b)

white = emission("lineW", (1.0, 0.97, 0.92), 6.0)
line_a = emission("lineA", (0.25, 0.7, 1.0), 7.0)
line_b = emission("lineB", (1.0, 0.45, 0.12), 7.0)
dim = emission("lineDim", (0.8, 0.82, 0.9), 1.2)
plane("centre", -0.035, 0.035, Y0, Y1, 0.005, white)
for x0, x1 in ((-7.6, 7.6),):
    plane("sideN", x0, x1, Y0, Y0 + 0.04, 0.005, dim)
    plane("sideF", x0, x1, Y1 - 0.04, Y1, 0.005, dim)
for sx, m in ((-1, line_a), (1, line_b)):
    y = Y0
    while y < Y1:
        plane("dash", sx * LINE_X - 0.03, sx * LINE_X + 0.03, y, min(Y1, y + 0.32), 0.005, m)
        y += 0.52
# centre circle
bpy.ops.mesh.primitive_torus_add(major_radius=1.25, minor_radius=0.022, major_segments=128, minor_segments=8, location=(0, 0.8, 0.005))
ring = bpy.context.active_object
ring.scale = (1, 1, 0.15)
ring.data.materials.append(white)
bpy.ops.mesh.primitive_torus_add(major_radius=1.45, minor_radius=0.01, major_segments=128, minor_segments=8, location=(0, 0.8, 0.005))
ring2 = bpy.context.active_object
ring2.scale = (1, 1, 0.15)
ring2.data.materials.append(dim)

# ---------------------------------------------------------------- LED board behind the court
board_y = 5.4
led = gradient_emission(
    "led",
    [(0.0, (0.02, 0.12, 0.5)), (0.44, (0.02, 0.06, 0.3)), (0.5, (0.08, 0.04, 0.16)), (0.56, (0.3, 0.03, 0.03)), (1.0, (0.5, 0.12, 0.02))],
    1.0,
    -16,
    16,
)
carbon = mat("carbon", (0.015, 0.016, 0.022), rough=0.35, coat=0.5)
box("boardBody", (32, 0.3, 0.8), (0, board_y + 0.16, 0.4), carbon)
plane_led = bpy.data.meshes.new("ledface")
plane_led.from_pydata([(-16, board_y, 0.06), (16, board_y, 0.06), (16, board_y, 0.74), (-16, board_y, 0.74)], [], [(0, 1, 2, 3)])
edge = gradient_emission("edge", [(0.0, (0.15, 0.6, 1.0)), (0.5, (0.9, 0.85, 1.0)), (1.0, (1.0, 0.45, 0.1))], 8.0, -16, 16)
for z0 in (0.74, 0.03):
    em = bpy.data.meshes.new("edge")
    em.from_pydata([(-16, board_y - 0.01, z0), (16, board_y - 0.01, z0), (16, board_y - 0.01, z0 + 0.035), (-16, board_y - 0.01, z0 + 0.035)], [], [(0, 1, 2, 3)])
    eo = bpy.data.objects.new("edge", em)
    scene.collection.objects.link(eo)
    eo.data.materials.append(edge)
lo = bpy.data.objects.new("ledface", plane_led)
scene.collection.objects.link(lo)
lo.data.materials.append(led)
ink = emission("ledtext", (1.0, 0.97, 0.94), 5.0)
for i, x in enumerate([-12, -4.0, 4.0, 12]):
    curve = bpy.data.curves.new("txt", "FONT")
    curve.body = "TYPE TUG" if i % 2 == 0 else "ARENA LEAGUE"
    curve.size = 0.4
    curve.extrude = 0.02
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    t = bpy.data.objects.new("txt", curve)
    scene.collection.objects.link(t)
    t.location = (x, board_y - 0.03, 0.4)
    t.rotation_euler = (math.radians(90), 0, 0)
    t.data.materials.append(ink)

# ---------------------------------------------------------------- stands + crowd
stand_m = mat("stand", (0.02, 0.022, 0.03), rough=0.7)
seat_cols = [(0.03, 0.05, 0.14), (0.12, 0.025, 0.03)]
crowd_cols = [(0.02, 0.02, 0.025), (0.035, 0.03, 0.03), (0.015, 0.02, 0.045), (0.05, 0.015, 0.015), (0.05, 0.045, 0.04), (0.07, 0.07, 0.08)]
crowd_m = [mat(f"crowd{i}", c, rough=0.8) for i, c in enumerate(crowd_cols)]
phone = emission("phone", (1.0, 0.95, 0.85), 30.0)
flash_a = emission("flashA", (0.3, 0.7, 1.0), 10.0)
flash_b = emission("flashB", (1.0, 0.5, 0.2), 10.0)

bm = bmesh.new()
lights_bm = bmesh.new()
TIERS = 18
for k in range(TIERS):
    y = 7.2 + k * 1.05
    z = 0.6 + k * 0.58
    box(f"tier{k}", (70, 1.05, 0.3), (0, y, z - 0.15), stand_m)
    # spectators: body + head blobs
    x = -34.0
    while x < 34:
        x += random.uniform(0.38, 0.62)
        if random.random() < 0.08:
            continue
        h = random.uniform(0.85, 1.05)
        mi = random.randrange(len(crowd_m))
        b = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.2, matrix=Matrix.Translation((x, y + 0.1, z + 0.35 * h)) @ Matrix.Diagonal((0.95, 0.7, 1.5 * h, 1)))
        for f in {f for v in b["verts"] for f in v.link_faces}:
            f.material_index = mi
        hd = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.11, matrix=Matrix.Translation((x, y + 0.05, z + 0.78 * h)))
        for f in {f for v in hd["verts"] for f in v.link_faces}:
            f.material_index = mi
        r = random.random()
        if r < 0.05:
            idx = 0 if r < 0.035 else (1 if x < 0 else 2)
            ph = bmesh.ops.create_icosphere(lights_bm, subdivisions=1, radius=0.045, matrix=Matrix.Translation((x + 0.1, y - 0.12, z + random.uniform(0.9, 1.4))))
            for f in {f for v in ph["verts"] for f in v.link_faces}:
                f.material_index = idx
me = bpy.data.meshes.new("crowd")
bm.to_mesh(me)
crowd = bpy.data.objects.new("crowd", me)
scene.collection.objects.link(crowd)
for m in crowd_m:
    crowd.data.materials.append(m)
me2 = bpy.data.meshes.new("phones")
lights_bm.to_mesh(me2)
phones = bpy.data.objects.new("phones", me2)
scene.collection.objects.link(phones)
for m in (phone, flash_a, flash_b):
    phones.data.materials.append(m)

# low wall in front of the stands with a second, thinner LED ribbon
box("wall", (70, 0.4, 0.7), (0, 6.8, 0.35), carbon)
ribbon = gradient_emission("ribbon", [(0.0, (0.1, 0.5, 1.0)), (0.5, (0.6, 0.5, 1.0)), (1.0, (1.0, 0.4, 0.1))], 4.0, -30, 30)
rb = bpy.data.meshes.new("ribbon")
rb.from_pydata([(-35, 6.59, 0.5), (35, 6.59, 0.5), (35, 6.59, 0.62), (-35, 6.59, 0.62)], [], [(0, 1, 2, 3)])
rbo = bpy.data.objects.new("ribbon", rb)
scene.collection.objects.link(rbo)
rbo.data.materials.append(ribbon)

# ---------------------------------------------------------------- roof + floodlights
box("roof", (90, 30, 0.5), (0, 24, 13.5), stand_m)
truss_m = mat("truss", (0.03, 0.033, 0.045), rough=0.5, metal=0.6)
for x in range(-40, 41, 4):
    box("truss", (0.12, 18, 0.12), (x, 18, 11.2), truss_m)
box("trussX", (90, 0.2, 0.2), (0, 12, 10.6), truss_m)
flood = emission("flood", (1.0, 0.97, 0.9), 120.0)
for side in (-1, 1):
    for j in range(2):
        cx = side * (9 + j * 9)
        box("floodframe", (2.8, 0.3, 1.1), (cx, 20, 10.2), truss_m)
        for i in range(6):
            for r in range(2):
                box("lamp", (0.34, 0.06, 0.34), (cx - 1.05 + i * 0.42, 19.84, 9.98 + r * 0.44), flood)


def spot(name, loc, target, energy, angle, color, blend=0.4):
    ld = bpy.data.lights.new(name, "SPOT")
    ld.energy = energy
    ld.spot_size = angle
    ld.spot_blend = blend
    ld.color = color
    ld.shadow_soft_size = 0.4
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    d = Vector(target) - Vector(loc)
    lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


for side in (-1, 1):
    for j in range(2):
        cx = side * (9 + j * 9)
        spot("flood", (cx, 19.6, 10.0), (side * 3.0 * (j + 1), 3.2, 0), 3500, math.radians(22), (1.0, 0.96, 0.9))
spot("washA", (-10, -4, 9), (-4, 2, 0), 2500, math.radians(40), (0.35, 0.6, 1.0), 0.8)
spot("washB", (10, -4, 9), (4, 2, 0), 2500, math.radians(40), (1.0, 0.5, 0.3), 0.8)
spot("centre", (0, -3, 12), (0, 0.6, 0), 14000, math.radians(30), (1.0, 0.95, 0.88), 0.9)

ld = bpy.data.lights.new("sky", "AREA")
ld.energy = 900
ld.size = 18
lo = bpy.data.objects.new("sky", ld)
scene.collection.objects.link(lo)
lo.location = (0, 1, 12)

# coloured washes on the stands: blue behind team A, red behind team B
for side, col in ((-1, (0.25, 0.45, 1.0)), (1, (1.0, 0.3, 0.15))):
    ld = bpy.data.lights.new("standwash", "AREA")
    ld.energy = 6000
    ld.size = 10
    ld.color = col
    lo = bpy.data.objects.new("standwash", ld)
    scene.collection.objects.link(lo)
    lo.location = (side * 14, 2, 9)
    lo.rotation_euler = (Vector((side * 12, 16, 4)) - lo.location).to_track_quat("-Z", "Y").to_euler()

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("DONE", OUT)
