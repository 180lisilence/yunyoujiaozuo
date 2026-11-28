"""无头渲染角色预览：正面(+Y)与背面(-Y)各一张 PNG，用于核对造型与朝向。"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = next((a for i, a in enumerate(argv) if a == "--out"), None)
OUT = argv[argv.index("--out") + 1] if out else "E:/doubaowork/yunyou-jiaozuo-1.0/tools/blender/preview.png"


def mat(name, hexv):
    h = hexv.lstrip("#")
    c = (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*c, 1)
    bsdf.inputs["Roughness"].default_value = 0.85
    return m


cloth = mat("cloth", "4ea1ff")
accent = mat("accent", "ffd166")
skin = mat("skin", "f2c9a0")
hair = mat("hair", "3a2a20")
shoe = mat("shoe", "2b2b2b")


def cube(name, loc, size, m):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(m)


def sphere(name, loc, r, m, zs=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=12, ring_count=8)
    o = bpy.context.active_object
    o.name = name
    o.scale.z = zs
    o.data.materials.append(m)


cube("legL", (-0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
cube("legR", (0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
cube("shoeL", (-0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe)
cube("shoeR", (0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe)
cube("torso", (0, 0, 1.18), (0.86, 0.52, 0.82), cloth)
cube("armL", (-0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
cube("armR", (0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
sphere("head", (0, 0, 1.98), 0.36, skin)
sphere("hair", (0, 0, 2.14), 0.37, hair, 0.65)
sphere("eyeL", (-0.13, 0.31, 1.96), 0.045, shoe)
sphere("eyeR", (0.13, 0.31, 1.96), 0.045, shoe)
cube("pack", (0, -0.42, 1.2), (0.55, 0.28, 0.70), accent)

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = 420
scene.render.resolution_y = 520

# 世界背景浅灰
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (0.78, 0.82, 0.88, 1)

# 主光
sun = bpy.data.lights.new("sun", "SUN")
sun.energy = 3
sun_o = bpy.data.objects.new("sun", sun)
sun_o.location = (2, -3, 5)
scene.collection.objects.link(sun_o)


def shoot(y, path):
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = (0, y, 1.3)
    direction = Vector((0, 0, 1.2)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


shoot(3.0, "E:/doubaowork/yunyou-jiaozuo-1.0/tools/blender/preview_front.png")
shoot(-3.0, "E:/doubaowork/yunyou-jiaozuo-1.0/tools/blender/preview_back.png")
print("PREVIEW_DONE")
