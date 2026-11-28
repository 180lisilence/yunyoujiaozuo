import bpy
op = bpy.ops.mesh.primitive_uv_sphere_add
props = list(op.get_rna_type().properties.keys())
print("UV_SPHERE_PROPS", props)
