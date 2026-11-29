"""
Blender 无头精细地标建模：为可几何化的核心点位导出静态 GLB。

用法：
  blender --background --python build_landmarks.py -- --outdir /abs/public/models/landmarks

产出（底座 z=0，Blender Z-up；three 侧放置时 group.position.y = 地形高度）：
  filmcity.glb      影视城：台基 + 主殿柱廊重檐 + 配殿 + 入口牌坊
  jiaozuostation.glb 焦作站：站房 + 中部候车厅 + 挑檐雨棚 + 站前台阶
  longyuanhu.glb    龙源湖电视塔：收分塔身 + 观景球舱 + 桅杆
  fengshanzhen.glb  缝山针：基座 + 月牙环 + 斜针

无骨架无动画，导出 NONE 动画模式；倒角固化进网格以减小 GLB 体积。
"""
import bpy
import sys
import os
import argparse
import math


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--outdir", required=True)
    return p.parse_args(argv)


def hex_rgb(h):
    h = h.lstrip("#").lstrip("0x")
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255)


def make_mat(name, hexstr, rough=0.85, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    bsdf.inputs["Base Color"].default_value = (*hex_rgb(hexstr), 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    return m


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def box(name, loc, size, mat, bevel=0.03):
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


def cyl(name, loc, r1, r2, depth, mat, verts=10, rot=None):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=r1, depth=depth, location=loc
    )
    o = bpy.context.active_object
    o.name = name
    o.scale.x = r2 / r1 if r1 > 0 else 1
    o.scale.y = r2 / r1 if r1 > 0 else 1
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    return o


def sph(name, loc, radius, mat, seg=12, ring=8):
    bpy.ops.mesh.primitive_uv_sphere_add(
        radius=radius, location=loc, segments=seg, ring_count=ring
    )
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    return o


def hip_roof(name, loc, radius, depth, mat):
    """四坡歇山顶：4 段圆锥旋转 45°，棱边对齐坐标轴。"""
    bpy.ops.mesh.primitive_cone_add(
        vertices=4, radius1=radius, radius2=0.0, depth=depth, location=loc
    )
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler.z = math.radians(45)
    o.data.materials.append(mat)
    return o


def apply_bevels():
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.modifiers:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for m in list(o.modifiers):
                if m.type == "BEVEL":
                    bpy.ops.object.modifier_apply(modifier=m.name)


# ---------------- 影视城 ----------------
def build_filmcity():
    stone = make_mat("stone", "b9b0a0")
    wall = make_mat("wall", "c9a878")
    tile = make_mat("tile", "3d4a5a", rough=0.9)
    red = make_mat("red", "a8543f")
    ridge = make_mat("ridge", "5a3a2a")

    # 台基
    box("platform", (0, 0, 0.3), (8.0, 5.0, 0.6), stone)
    # 主殿墙体
    box("hall", (0, 0, 1.7), (5.0, 3.0, 2.2), wall)
    # 主殿重檐屋顶
    hip_roof("roof_main", (0, 0, 3.1), 3.6, 1.5, tile)
    box("ridge_main", (0, 0, 3.85), (2.4, 0.28, 0.28), ridge, bevel=0.02)
    # 前廊柱
    for i, x in enumerate((-2.0, -0.7, 0.7, 2.0)):
        cyl(f"col_{i}", (x, 1.55, 1.7), 0.18, 0.18, 2.2, red, verts=8)
    # 两侧配殿
    for side, x in (("L", -3.5), ("R", 3.5)):
        box(f"wing_{side}", (x, 0, 1.3), (2.2, 2.6, 1.6), wall)
        hip_roof(f"wing_roof_{side}", (x, 0, 2.35), 1.7, 1.0, tile)
    # 入口牌坊（前置）
    for side, x in (("L", -1.6), ("R", 1.6)):
        cyl(f"gate_col_{side}", (x, -2.3, 1.5), 0.22, 0.22, 3.0, red, verts=8)
    box("gate_beam", (0, -2.3, 3.0), (4.2, 0.5, 0.6), red)
    hip_roof("gate_roof", (0, -2.3, 3.55), 2.6, 0.9, tile)


# ---------------- 焦作站 ----------------
def build_station():
    stone = make_mat("stone", "c9c2b2")
    body = make_mat("body", "d8dde3", rough=0.8)
    glass = make_mat("glass", "6fb7d9", rough=0.35, metallic=0.1)
    canopy = make_mat("canopy", "8fa3bd", rough=0.7)

    # 站前台阶
    box("steps", (0, -1.9, 0.15), (7.0, 2.0, 0.3), stone)
    # 站房主体
    box("main", (0, 0, 2.1), (7.5, 3.6, 3.0), body)
    # 中部候车厅凸起
    box("lobby", (0, 0, 4.4), (3.0, 2.8, 1.6), body)
    # 大挑檐雨棚（向前 +Y 挑出）
    box("canopy", (0, 1.7, 3.5), (8.2, 1.5, 0.35), canopy)
    # 正面玻璃带
    box("glass_band", (0, 1.83, 2.2), (6.8, 0.12, 0.9), glass)
    # 两侧附楼
    for side, x in (("L", -4.5), ("R", 4.5)):
        box(f"annex_{side}", (x, 0, 1.7), (1.6, 3.0, 2.2), body)


# ---------------- 龙源湖电视塔 ----------------
def build_tvtower():
    stone = make_mat("base", "b9b0a0")
    steel = make_mat("steel", "8fa3bd", rough=0.55, metallic=0.35)
    cabin = make_mat("cabin", "4ea1ff", rough=0.4)
    dark = make_mat("dark", "556274", rough=0.6, metallic=0.3)

    cyl("pedestal", (0, 0, 0.3), 1.4, 1.2, 0.6, stone, verts=12)
    # 三段收分塔身
    cyl("shaft1", (0, 0, 1.9), 0.55, 0.45, 2.6, steel, verts=10)
    cyl("shaft2", (0, 0, 4.5), 0.45, 0.35, 2.6, steel, verts=10)
    cyl("shaft3", (0, 0, 6.9), 0.35, 0.22, 2.2, steel, verts=10)
    # 观景球舱 + 环带
    sph("cabin", (0, 0, 8.0), 0.85, cabin)
    cyl("cabin_ring", (0, 0, 8.0), 0.95, 0.95, 0.25, steel, verts=12)
    # 桅杆 + 顶端小球
    cyl("mast", (0, 0, 9.3), 0.07, 0.07, 1.8, dark, verts=6)
    sph("mast_tip", (0, 0, 10.25), 0.12, dark, seg=8, ring=6)


# ---------------- 缝山针 ----------------
def build_needle():
    stone = make_mat("base", "9a9284")
    steel = make_mat("steel", "d8dde3", rough=0.4, metallic=0.4)

    box("pedestal", (0, 0, 0.25), (2.4, 2.4, 0.5), stone)
    # 月牙环（竖直半环，绕 X 轴立起）
    bpy.ops.mesh.primitive_torus_add(
        major_radius=1.6, minor_radius=0.12, major_segments=28, minor_segments=6,
        location=(0, 0, 2.4), rotation=(math.radians(90), 0, 0),
    )
    ring = bpy.context.active_object
    ring.name = "crescent"
    ring.data.materials.append(steel)
    # 斜针：从基座斜向上穿出月牙
    rod = cyl("needle", (0.3, 0, 3.0), 0.14, 0.22, 5.5, steel, verts=8,
              rot=(0, math.radians(18), 0))
    bpy.ops.mesh.primitive_cone_add(
        vertices=8, radius1=0.2, radius2=0.0, depth=0.9, location=(1.0, 0, 5.9)
    )
    tip = bpy.context.active_object
    tip.name = "needle_tip"
    tip.rotation_euler.y = math.radians(18)
    tip.data.materials.append(steel)


BUILDERS = {
    "filmcity": build_filmcity,
    "jiaozuostation": build_station,
    "longyuanhu": build_tvtower,
    "fengshanzhen": build_needle,
}


def main():
    a = parse_args()
    os.makedirs(a.outdir, exist_ok=True)
    for name, fn in BUILDERS.items():
        clear_scene()
        fn()
        apply_bevels()
        out = os.path.join(a.outdir, f"{name}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out,
            export_format="GLB",
            export_apply=True,
            use_selection=False,
        )
        print("GLB_EXPORTED", out)
    print("LANDMARKS_DONE", len(BUILDERS))


if __name__ == "__main__":
    main()
