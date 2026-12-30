"""Builds the animated Kashi market scene, then exports a GLB and renders the poster and app icons.

Run with Blender:       blender -b -P frontend/blender/make_scene.py
or with the bpy wheel:  python frontend/blender/make_scene.py
"""
import math
import os
import bpy
from mathutils import Vector

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public"))
FRAMES = 240

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, FRAMES
scene.render.fps = 24


def linear(c):
    return tuple(((v / 255) / 12.92) if v / 255 <= 0.04045 else (((v / 255) + 0.055) / 1.055) ** 2.4 for v in c)


def mat(name, hex_, rough=0.6, metal=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    col = (*linear([int(hex_[i:i + 2], 16) for i in (0, 2, 4)]), 1)
    b.inputs["Base Color"].default_value = col
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if glow:
        b.inputs["Emission Color"].default_value = col
        b.inputs["Emission Strength"].default_value = glow
    return m


TEAL, DEEP, GOLD = mat("teal", "0f7a80"), mat("deep", "0a4246"), mat("gold", "f4b133", 0.4)
RED, CREAM, WHITE = mat("red", "c23a22"), mat("cream", "fff3d6"), mat("white", "ffffff", 0.3)
WOOD, DARK, GREY = mat("wood", "a9713f"), mat("dark", "10292d", 0.5), mat("grey", "9fb3b0", 0.35, 0.6)
GLASS, LIGHT, GREEN = mat("glass", "bfeeed", 0.1, 0.3), mat("light", "ffd88a", 0.3, 0.0, 2.0), mat("green", "4a8a2a")


def finish(obj, material, parent=None, bevel=0.04):
    obj.data.materials.append(material)
    if bevel and obj.type == "MESH":
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width, mod.segments = bevel, 2
    if parent:
        obj.parent = parent
    return obj


def box(name, size, at, material, parent=None, bevel=0.04, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=at, rotation=rot)
    o = bpy.context.object
    o.name = name
    for v in o.data.vertices:
        v.co = Vector((v.co.x * size[0] / 2, v.co.y * size[1] / 2, v.co.z * size[2] / 2))
    return finish(o, material, parent, bevel)


def cyl(name, r, depth, at, material, parent=None, rot=(0, 0, 0), verts=24):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=at, rotation=rot, vertices=verts)
    o = bpy.context.object
    o.name = name
    return finish(o, material, parent, 0.02)


def ball(name, r, at, material, parent=None):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=r, location=at, subdivisions=2)
    o = bpy.context.object
    o.name = name
    return finish(o, material, parent, 0)


def empty(name, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.location = at
    return o


def key(obj, path, frames_values):
    for frame, value in frames_values:
        setattr(obj, path, value)
        obj.keyframe_insert(data_path=path, frame=frame)


# ---- ground and road ----
cyl("island", 7.2, 0.5, (0, 0, -0.25), CREAM, verts=64)
cyl("rim", 7.35, 0.22, (0, 0, -0.42), DEEP, verts=64)
bpy.ops.mesh.primitive_torus_add(major_radius=5.5, minor_radius=0.62, location=(0, 0, 0.0), major_segments=72)
road = bpy.context.object
road.scale.z = 0.08
finish(road, DARK, bevel=0)
for i in range(24):
    a = i * math.tau / 24
    box(f"dash{i}", (0.5, 0.09, 0.02), (5.5 * math.cos(a), 5.5 * math.sin(a), 0.07), WHITE, bevel=0, rot=(0, 0, a + math.pi / 2))

# ---- shop ----
sx, sy = -1.7, -0.5
box("shop_body", (3.2, 2.4, 2.1), (sx, sy, 1.05), TEAL)
box("shop_roof", (3.45, 2.65, 0.22), (sx, sy, 2.2), DEEP)
box("sign", (2.6, 0.16, 0.55), (sx, sy - 1.22, 2.55), GOLD)
for i in range(3):  # abstract lettering blocks on the sign
    box(f"letter{i}", (0.42, 0.05, 0.24), (sx - 0.62 + i * 0.62, sy - 1.32, 2.55), DEEP, bevel=0.01)
for i in range(8):  # striped awning
    box(f"awning{i}", (0.4, 0.75, 0.09), (sx - 1.4 + i * 0.4, sy - 1.5, 1.6), RED if i % 2 else WHITE, rot=(math.radians(22), 0, 0), bevel=0.02)
box("door", (0.75, 0.08, 1.25), (sx - 0.9, sy - 1.22, 0.63), DARK)
box("knob", (0.08, 0.06, 0.08), (sx - 0.66, sy - 1.29, 0.65), GOLD)
box("window", (1.6, 0.07, 0.85), (sx + 0.55, sy - 1.22, 0.85), GLASS)
for i in range(5):  # goods in the window
    box(f"item{i}", (0.2, 0.08, 0.26 + 0.08 * (i % 3)), (sx + i * 0.3 - 0.05, sy - 1.27, 0.62 + 0.04 * (i % 3)), [GOLD, RED, GREEN, CREAM, WHITE][i], bevel=0.02)
box("counter", (1.4, 0.45, 0.5), (sx + 0.6, sy - 1.9, 0.25), WOOD)
for i in range(3):
    ball(f"produce{i}", 0.17, (sx + 0.2 + i * 0.42, sy - 1.9, 0.65), [RED, GOLD, GREEN][i])
for i, x in enumerate((-1.45, 1.45)):
    ball(f"lamp{i}", 0.11, (sx + x, sy - 1.35, 1.95), LIGHT)

# ---- godown with racks ----
gx, gy = 1.9, 1.2
box("godown_back", (3.0, 0.16, 2.4), (gx, gy + 1.15, 1.2), GREY)
for side in (-1.45, 1.45):
    box(f"godown_side{side}", (0.14, 2.3, 2.4), (gx + side, gy, 1.2), GREY)
box("godown_roof_l", (1.75, 2.6, 0.14), (gx - 0.8, gy, 2.7), RED, rot=(0, math.radians(-22), 0))
box("godown_roof_r", (1.75, 2.6, 0.14), (gx + 0.8, gy, 2.7), RED, rot=(0, math.radians(22), 0))
for level in range(3):
    z = 0.25 + level * 0.68
    box(f"shelf{level}", (2.65, 1.0, 0.07), (gx, gy + 0.55, z), DARK, bevel=0.01)
    for i in range(5):
        if (i + level) % 4 != 3:
            h = 0.3 + 0.08 * ((i * 2 + level) % 3)
            box(f"stock{level}_{i}", (0.4, 0.55, h), (gx - 1.05 + i * 0.52, gy + 0.55, z + h / 2 + 0.04), [WOOD, GOLD, CREAM, TEAL][(i + level) % 4])

# ---- delivery truck driving around the island ----
pivot = empty("truck_orbit")
truck = empty("truck", (0, -5.5, 0))
truck.parent = pivot
box("cargo", (1.15, 0.72, 0.8), (-0.3, 0, 0.72), GOLD, truck, 0.08)
box("cab", (0.58, 0.72, 0.66), (0.62, 0, 0.62), RED, truck, 0.1)
box("windscreen", (0.06, 0.58, 0.28), (0.92, 0, 0.76), GLASS, truck, 0.01)
box("stripe", (1.16, 0.74, 0.12), (-0.3, 0, 0.6), DEEP, truck, 0.01)
for i, (x, y) in enumerate(((-0.6, -0.36), (-0.6, 0.36), (0.6, -0.36), (0.6, 0.36))):
    wheel = cyl(f"wheel{i}", 0.21, 0.15, (x, y, 0.24), DARK, truck, rot=(math.pi / 2, 0, 0))
    cyl(f"hub{i}", 0.09, 0.17, (x, y, 0.24), GREY, truck, rot=(math.pi / 2, 0, 0))
key(pivot, "rotation_euler", [(1 + i * 24, (0, 0, math.tau * i / 10)) for i in range(11)])

# ---- floating cartons, coins and trees ----
for i, (x, y, z) in enumerate(((-4.0, 1.4, 2.6), (0.1, -2.6, 3.4), (4.1, -1.1, 2.8))):
    carton = box(f"carton{i}", (0.55, 0.55, 0.45), (x, y, z), WOOD)
    box(f"tape{i}", (0.57, 0.14, 0.47), (0, 0, 0), GOLD, carton, 0.01)
    key(carton, "location", [(1, (x, y, z)), (61, (x, y, z + 0.45)), (121, (x, y, z)), (181, (x, y, z + 0.45)), (240, (x, y, z))])
    key(carton, "rotation_euler", [(1, (0, 0, 0)), (121, (0, 0, math.pi)), (240, (0, 0, math.tau))])
for i, (x, y) in enumerate(((-0.4, 2.6), (3.6, -2.4))):
    coin = cyl(f"coin{i}", 0.34, 0.09, (x, y, 1.8 + i * 0.4), GOLD, rot=(math.pi / 2, 0, 0))
    key(coin, "rotation_euler", [(1 + j * 30, (math.pi / 2, 0, j * math.pi / 2)) for j in range(9)])
for i, (x, y, s) in enumerate(((-4.2, -1.2, 1.0), (-3.4, 2.8, 0.8), (4.0, 1.9, 0.9), (1.2, -3.2, 0.7), (-1.0, 3.6, 1.1))):
    cyl(f"trunk{i}", 0.09 * s, 0.7 * s, (x, y, 0.35 * s), WOOD)
    ball(f"leaves{i}", 0.5 * s, (x, y, 0.95 * s), GREEN)

for o in scene.collection.objects:
    if o.animation_data and o.animation_data.action:
        action = o.animation_data.action
        curves = [fc for layer in action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
        for fc in curves:
            for point in fc.keyframe_points:
                point.interpolation = "LINEAR" if o.name.startswith(("truck", "coin")) else "BEZIER"

os.makedirs(os.path.join(ROOT, "models"), exist_ok=True)
os.makedirs(os.path.join(ROOT, "icons"), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(ROOT, "models", "kashi-market.glb"),
    export_format="GLB",
    export_apply=True,
    export_animations=True,
    export_animation_mode="SCENE",
    export_yup=True,
)

# ---- stills: poster fallback and app icons ----
target = empty("target", (0, 0, 0.9))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
track = cam.constraints.new("TRACK_TO")
track.target, track.track_axis, track.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"
cam.data.type = "ORTHO"
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.data.angle = 3.2, 0.2
sun.rotation_euler = (math.radians(48), 0, math.radians(-30))
scene.collection.objects.link(sun)
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.75, 0.86, 0.85, 1)
bg.inputs["Strength"].default_value = 0.75
scene.render.engine = "CYCLES"
scene.cycles.samples = 40
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "Standard"


def render(path, w, h, location, ortho, transparent=True):
    cam.location = location
    cam.data.ortho_scale = ortho
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


scene.frame_set(20)
render(os.path.join(ROOT, "models", "poster.png"), 1200, 900, (9, -14, 9), 16.5)

# icon: the shopfront alone on brand colour
keep = ("shop_", "sign", "letter", "awning", "door", "knob", "window", "item", "lamp")
for o in list(scene.collection.objects):
    if o.type == "MESH" and not o.name.startswith(keep):
        o.hide_render = True
target.location = (sx, sy - 0.5, 1.35)
bg.inputs["Color"].default_value = (*linear((244, 177, 51)), 1)
bg.inputs["Strength"].default_value = 1.0
for size, name, ortho in ((512, "icon-512", 4.4), (192, "icon-192", 4.4), (512, "maskable-512", 5.8), (180, "apple-180", 4.8)):
    render(os.path.join(ROOT, "icons", name + ".png"), size, size, (sx + 3.5, sy - 9, 5), ortho, transparent=False)
print("done")
