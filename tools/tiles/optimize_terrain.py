import bpy, os, sys
ids=['fenglinxia','qinglongxia','chenjiagou','jiayingguan','xidajing']
root=r'E:\doubaowork\yunyou-jiaozuo-1.0'
out=os.path.join(root,'tools','recon','opt')
os.makedirs(out,exist_ok=True)
for id in ids:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src=os.path.join(root,'tools','recon',f'{id}_terrain.glb')
    bpy.ops.import_scene.gltf(filepath=src)
    meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
    if not meshes: raise SystemExit('NO_MESH '+id)
    obj=meshes[0]
    bpy.context.view_layer.objects.active=obj
    for o in bpy.context.selected_objects: o.select_set(False)
    obj.select_set(True)
    mod=obj.modifiers.new('dec','DECIMATE'); mod.decimate_type='COLLAPSE'; mod.ratio=0.01
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for img in bpy.data.images:
        if img.size[0] > 512 or img.size[1] > 512:
            img.scale(512, 512)
    dst=os.path.join(out,f'{id}_terrain.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=True)
    print('OPT',id,'verts',len(obj.data.vertices),'size',os.path.getsize(dst))
print('DONE')

