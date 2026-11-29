"""无头渲染已导出 GLB 的正面预览 PNG，用于核对造型/朝向/配色。

用法：
  blender --background --python preview_glb.py -- --glb /abs/student.glb --out /abs/preview.png
"""
import bpy
import sys
import math
import argparse
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--glb", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--res", type=int, default=760)
    p.add_argument("--yaw", type=float, default=16.0)
    p.add_argument("--action", type=str, default="")
    p.add_argument("--frame", type=int, default=0)
    return p.parse_args(argv)


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def main():
    a = parse_args()
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=a.glb)

    # 可选：切换到指定动画剪辑并定格到某一帧，用于核对走路姿态
    if a.action:
        for o in bpy.context.scene.objects:
            if o.type == "ARMATURE" and o.animation_data:
                act = bpy.data.actions.get(a.action)
                if act:
                    o.animation_data.action = act
                    print("ACTION_SET", a.action, "frame", a.frame)
                    break
    if a.frame:
        bpy.context.scene.frame_set(a.frame)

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
    scene.render.resolution_x = a.res
    scene.render.resolution_y = int(a.res * 1.3)
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
        scene.view_settings.exposure = 0.0
    except Exception:
        pass

    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.92, 0.93, 0.95, 1)
    bg.inputs[1].default_value = 0.75

    # 地面（接收阴影，脚底落位）
    mesh = bpy.data.meshes.new("floor")
    mesh.from_pydata(
        [(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)]
    )
    floor_o = bpy.data.objects.new("floor", mesh)
    fmat = bpy.data.materials.new("floorMat")
    fmat.use_nodes = True
    b = next(n for n in fmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.93, 0.93, 0.94, 1)
    b.inputs["Roughness"].default_value = 0.95
    mesh.materials.append(fmat)
    scene.collection.objects.link(floor_o)

    def add_light(name, kind, loc, energy, size_=1.5, rot=None):
        lt = bpy.data.lights.new(name, kind)
        lt.energy = energy
        if kind == "AREA":
            lt.size = size_
        o = bpy.data.objects.new(name, lt)
        o.location = loc
        if rot:
            o.rotation_euler = rot
        else:
            d = (Vector((0, 0, center.z)) - Vector(loc)).normalized()
            o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(o)

    # 主光：右上前方（正面受光）
    add_light("key", "AREA", (3.2, 4.0, 4.6), 420, 5.0)
    # 补光：左前
    add_light("fill", "AREA", (-3.6, 2.6, 2.2), 130, 4.5)
    # 轮廓光：后方
    add_light("rim", "AREA", (-1.2, -4.0, 3.4), 220, 3.5)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 1.6
    sun_o = bpy.data.objects.new("sun", sun)
    sun_o.rotation_euler = (0.9, 0.15, 2.3)
    scene.collection.objects.link(sun_o)

    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    dist = max(size.x, size.z) * 2.4 + 1.5
    yaw = math.radians(a.yaw)
    cam.location = (center.x + math.sin(yaw) * dist,
                    center.y + math.cos(yaw) * dist,
                    center.z + 0.035 * dist)
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size.z * 1.18
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = a.out
    bpy.ops.render.render(write_still=True)
    print("PREVIEW_DONE", a.out)


if __name__ == "__main__":
    main()
