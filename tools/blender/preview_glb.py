"""无头渲染已导出 GLB 的正面预览 PNG，用于核对造型/朝向/配色。

用法：
  blender --background --python preview_glb.py -- --glb /abs/student.glb --out /abs/preview.png
"""
import bpy
import sys
import argparse
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--glb", required=True)
    p.add_argument("--out", required=True)
    return p.parse_args(argv)


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def main():
    a = parse_args()
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=a.glb)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    center = Vector((0, 0, 1.15))
    size = Vector((1, 1, 2.3))
    if meshes:
        mins = Vector((1e9, 1e9, 1e9))
        maxs = Vector((-1e9, -1e9, -1e9))
        for o in meshes:
            for corner in o.bound_box:
                w = o.matrix_world @ Vector(corner)
                mins.x = min(mins.x, w.x); maxs.x = max(maxs.x, w.x)
                mins.y = min(mins.y, w.y); maxs.y = max(maxs.y, w.y)
                mins.z = min(mins.z, w.z); maxs.z = max(maxs.z, w.z)
        center = (mins + maxs) * 0.5
        size = maxs - mins

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 420
    scene.render.resolution_y = 520

    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.8, 0.82, 0.86, 1)

    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.5
    sun_o = bpy.data.objects.new("sun", sun)
    sun_o.location = (2, -3, 5)
    scene.collection.objects.link(sun_o)
    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = 60
    fill_o = bpy.data.objects.new("fill", fill)
    fill_o.location = (-3, -2, 3)
    scene.collection.objects.link(fill_o)

    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    dist = max(size.x, size.z) * 2.2 + 1.5
    cam.location = (center.x, center.y + dist, center.z + 0.15)
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size.z * 1.25
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = a.out
    bpy.ops.render.render(write_still=True)
    print("PREVIEW_DONE", a.out)


if __name__ == "__main__":
    main()
