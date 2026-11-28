"""
Blender 无头建模脚本：程序化搭建低多边形卡通角色并导出 GLB。
用法：
  blender --background --python build_character.py -- \
    --cloth 4ea1ff --accent ffd166 --out /abs/path/xxx.glb --name student

坐标系：Blender Z 向上，脚底在 z=0，总高约 2.3 米；
glTF 导出时自动转 Y-up，Three.js GLTFLoader 加载后与现有角色位姿对齐。
本期为静态外观模型，骨骼动画后续在 Blender 绑骨版本中接入。
"""
import bpy
import sys
import argparse


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--cloth", default="4ea1ff", help="上衣/外套配色 hex")
    p.add_argument("--accent", default="ffd166", help="裤子/配饰配色 hex")
    p.add_argument("--skin", default="f2c9a0")
    p.add_argument("--hair", default="3a2a20")
    p.add_argument("--shoe", default="2b2b2b")
    p.add_argument("--out", required=True)
    p.add_argument("--name", default="character")
    return p.parse_args(argv)


def hex_rgb(h):
    h = h.lstrip("#").lstrip("0x")
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255)


def make_mat(name, hexstr):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        raise RuntimeError("Principled BSDF node not found")
    bsdf.inputs["Base Color"].default_value = (*hex_rgb(hexstr), 1.0)
    bsdf.inputs["Roughness"].default_value = 0.85
    return m


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def cube(name, loc, size, mat, bevel=0.04):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    if bevel > 0:
        mod = o.modifiers.new("edge", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return o


def sphere(name, loc, radius, mat, zscale=1.0, segments=12, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(
        radius=radius, location=loc, segments=segments, ring_count=rings
    )
    o = bpy.context.active_object
    o.name = name
    o.scale.z = zscale
    o.data.materials.append(mat)
    return o


def build(a):
    cloth = make_mat("cloth", a.cloth)
    accent = make_mat("accent", a.accent)
    skin = make_mat("skin", a.skin)
    hair = make_mat("hair", a.hair)
    shoe = make_mat("shoe", a.shoe)

    # 腿（髋部 z=0.72，脚底 z=0）
    cube("legL", (-0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
    cube("legR", (0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
    # 鞋
    cube("shoeL", (-0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe, bevel=0.03)
    cube("shoeR", (0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe, bevel=0.03)
    # 躯干
    cube("torso", (0, 0, 1.18), (0.86, 0.52, 0.82), cloth)
    # 手臂（肩部 z=1.5）
    cube("armL", (-0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
    cube("armR", (0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
    # 头 + 头发（扁球冠盖头顶，露出面部）+ 眼睛
    sphere("head", (0, 0, 1.98), 0.36, skin)
    sphere("hair", (0, 0, 2.14), 0.37, hair, zscale=0.65)
    sphere("eyeL", (-0.13, 0.31, 1.96), 0.045, shoe, segments=8, rings=6)
    sphere("eyeR", (0.13, 0.31, 1.96), 0.045, shoe, segments=8, rings=6)
    # 背包（背部 y 负侧）
    cube("pack", (0, -0.42, 1.2), (0.55, 0.28, 0.70), accent)

    # 角色根对象，便于游戏内整体定位
    root = bpy.data.objects.new(a.name, None)
    bpy.context.collection.objects.link(root)
    for o in list(bpy.context.collection.objects):
        if o != root and o.parent is None:
            o.parent = root


def main():
    a = parse_args()
    clear_scene()
    build(a)
    # 固化倒角修改器：把圆角写进网格，避免导出携带未应用 modifier、减小 GLB 体积
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.modifiers:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for m in list(o.modifiers):
                bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.export_scene.gltf(
        filepath=a.out,
        export_format="GLB",
        export_apply=True,
        use_selection=False,
    )
    print("GLB_EXPORTED", a.out)


main()
