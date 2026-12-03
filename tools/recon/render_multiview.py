import bpy, sys, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
glb, out_prefix = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mins = Vector((1e9, 1e9, 1e9)); maxs = Vector((-1e9, -1e9, -1e9))
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mins = Vector((min(mins[i], w[i]) for i in range(3)))
        maxs = Vector((max(maxs[i], w[i]) for i in range(3)))
center = (mins + maxs) / 2
size = (maxs - mins).length

cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data)
bpy.context.collection.objects.link(cam); bpy.context.scene.camera = cam
cam_data.lens = 50

sun_data = bpy.data.lights.new('sun', 'SUN'); sun_data.energy = 4
sun = bpy.data.objects.new('sun', sun_data); bpy.context.collection.objects.link(sun)
sun.rotation_euler = (0.7, 0.2, 1.1)
world = bpy.data.worlds.new('w'); world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.62, 0.72, 1)
bpy.context.scene.world = world

scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 640; scene.render.resolution_y = 480
for i, az in enumerate([0, 90, 180, 270]):
    a = math.radians(az)
    cam.location = center + Vector((size * 0.75 * math.cos(a), size * 0.75 * math.sin(a), size * 0.38))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{out_prefix}_{i}.png'
    bpy.ops.render.render(write_still=True)
print('done')
