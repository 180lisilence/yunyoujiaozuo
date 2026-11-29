"""导入 GLB 并打印每个网格对象的世界包围盒，用于定位分件尺度/错位问题。
用法：blender --background --python dump_bbox.py -- --glb <path>
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
glb = argv[argv.index("--glb") + 1]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=glb)

rows = []
for o in bpy.context.scene.objects:
    if o.type != "MESH":
        continue
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    rows.append((o.name, min(xs), max(xs), min(ys), max(ys), min(zs), max(zs), len(o.data.vertices)))

rows.sort(key=lambda r: -r[6])
print("NAME\tXmin\tXmax\tYmin\tYmax\tZmin\tZmax\tVerts")
for r in rows:
    print("%s\t%.3f\t%.3f\t%.3f\t%.3f\t%.3f\t%.3f\t%d" % r)
print("MESH_COUNT", len(rows))
