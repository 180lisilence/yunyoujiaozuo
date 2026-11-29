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


def cone(name, loc, radius, depth, mat, verts=8, squash=(1, 1)):
    """通用圆锥体，用于山体。"""
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=radius, radius2=0.0, depth=depth, location=loc
    )
    o = bpy.context.active_object
    o.name = name
    o.scale.x = squash[0]
    o.scale.y = squash[1]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    return o


# ---------------- 云台山 ----------------
def build_yuntaishan():
    rock = make_mat("rock", "8b6a52", rough=0.95)
    rock2 = make_mat("rock2", "a07a5c", rough=0.95)
    green = make_mat("hillgreen", "4f7a46", rough=1)
    water = make_mat("water", "5fb6dd", rough=0.25, metallic=0.1)
    foam = make_mat("foam", "e6f6ff", rough=0.5)
    stone = make_mat("stone", "b7b0a2", rough=0.9)
    deck = make_mat("deck", "6b5a48", rough=0.9)

    # 主峰 + 两侧次峰（长轴沿 X）
    cone("peak_main", (0.0, 0.4, 3.6), 2.6, 7.2, rock2, verts=9, squash=(1.15, 0.85))
    cone("peak_west", (-3.2, -0.3, 2.4), 2.0, 4.8, rock, verts=8, squash=(1.2, 0.8))
    cone("peak_east", (3.4, -0.6, 2.0), 1.7, 4.0, green, verts=8, squash=(1.1, 0.85))
    # 山脚绿坡
    cone("slope_front", (-1.2, -2.2, 1.0), 2.2, 2.0, green, verts=9, squash=(1.6, 0.7))
    # 断崖红岩层
    box("cliff_band", (0.0, 0.2, 2.1), (4.6, 2.4, 0.35), rock)
    # 瀑布（主峰前壁）+ 落水潭
    box("fall", (0.6, -1.45, 2.6), (0.9, 0.08, 3.4), foam)
    cyl("pool", (0.6, -2.4, 0.1), 1.5, 1.5, 0.2, water, verts=16)
    # 观景木栈道与栏杆
    box("boardwalk", (-2.0, -3.1, 0.45), (4.4, 1.0, 0.15), deck)
    for i, x in enumerate((-3.8, -2.9, -2.0, -1.1, -0.2)):
        cyl(f"rail_{i}", (x, -3.55, 0.85), 0.06, 0.06, 0.8, deck, verts=6)
    box("rail_top", (-2.0, -3.55, 1.25), (4.2, 0.08, 0.08), deck)
    # 山门石柱
    for side, x in (("L", -2.4), ("R", 2.4)):
        box(f"gate_pillar_{side}", (x, -4.4, 1.2), (0.45, 0.45, 2.4), stone)
    box("gate_lintel", (0, -4.4, 2.35), (5.4, 0.5, 0.35), stone)


# ---------------- 青天河 ----------------
def build_qingtianhe():
    water = make_mat("water", "4fa9c9", rough=0.2, metallic=0.15)
    rock = make_mat("rock", "7f6a50", rough=0.95)
    green = make_mat("green", "527a4a", rough=1)
    boat = make_mat("boat", "d9d2c0", rough=0.7)
    wood = make_mat("wood", "8a6a48", rough=0.9)

    # 河道（沿 X 方向延伸）
    box("river", (0, 0, 0.15), (14.0, 3.2, 0.3), water)
    # 两岸山体（长条锥体，沿 X 排布）
    for side, y in (("N", 3.4), ("S", -3.4)):
        for i, x in enumerate((-4.6, -1.6, 1.4, 4.4)):
            cone(f"ridge_{side}_{i}", (x, y, 1.9 + (i % 2) * 0.5), 1.7, 4.2, rock if i % 2 == 0 else green, verts=7, squash=(1.25, 0.9))
    # 码头与游船
    box("pier_deck", (0.0, -1.75, 0.55), (2.2, 1.2, 0.2), wood)
    cyl("pier_post", (0.0, -2.3, 0.4), 0.1, 0.1, 0.8, wood, verts=6)
    box("boat_hull", (2.9, 0.25, 0.45), (2.0, 0.9, 0.4), boat)
    box("boat_cabin", (2.9, 0.25, 0.95), (1.0, 0.7, 0.6), boat)
    # 峡谷入口石门
    for side, x in (("L", -6.4), ("R", 6.4)):
        box(f"gate_{side}", (x, 0, 1.5), (0.6, 0.6, 3.0), rock)


# ---------------- 神农山 ----------------
def build_shennongshan():
    rock = make_mat("rock", "8d6f55", rough=0.95)
    green = make_mat("green", "4d7544", rough=1)
    stone = make_mat("stone", "b9b3a4", rough=0.9)
    red = make_mat("red", "9c4b3c", rough=0.85)

    # 三座尖峰（中峰最高）
    cone("peak_main", (0.0, 0.0, 4.0), 1.9, 8.0, rock, verts=8, squash=(1.0, 0.95))
    cone("peak_a", (-3.0, -0.8, 2.4), 1.5, 4.8, green, verts=7, squash=(1.1, 0.9))
    cone("peak_b", (3.1, -0.5, 2.1), 1.4, 4.2, rock, verts=7, squash=(1.0, 0.95))
    # 山顶小亭（神农祭天坛）
    box("terrace", (0.0, 0.0, 7.1), (1.6, 1.6, 0.4), stone)
    for i, (x, y) in enumerate(((-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6))):
        cyl(f"pav_col_{i}", (x, y, 7.9), 0.09, 0.09, 1.2, red, verts=6)
    hip_roof("pav_roof", (0.0, 0.0, 8.65), 1.3, 0.7, red)
    # 登山步道（折线）
    for i, (x, y, z) in enumerate(((-2.4, -1.6, 0.5), (-1.6, -1.9, 1.2), (-0.8, -1.7, 1.9), (0.0, -1.2, 2.6))):
        box(f"path_{i}", (x, y, z), (1.2, 0.5, 0.25), stone)
    # 山脚牌坊
    for side, x in (("L", -1.8), ("R", 1.8)):
        box(f"gate_{side}", (x, -3.6, 1.3), (0.35, 0.35, 2.6), red)
    box("gate_beam", (0, -3.6, 2.5), (4.0, 0.4, 0.3), red)


# ---------------- 大沙河生态长廊 ----------------
def build_dashahe():
    grass = make_mat("grass", "5d8a4e", rough=1)
    path = make_mat("path", "c9b892", rough=0.9)
    water = make_mat("water", "58b0cf", rough=0.2, metallic=0.1)
    bridge = make_mat("bridge", "d8d2c4", rough=0.7)
    trunk = make_mat("trunk", "6b4f36", rough=0.9)
    leaf = make_mat("leaf", "3f6b3a", rough=1)

    # 河带（横向贯穿）
    box("river", (0, 0, 0.12), (14.0, 2.6, 0.24), water)
    # 两岸绿地与步道
    for side, y in (("N", 2.6), ("S", -2.6)):
        box(f"bank_{side}", (0, y, 0.18), (14.0, 2.2, 0.36), grass)
        box(f"trail_{side}", (0, y, 0.4), (13.2, 0.7, 0.08), path)
        for i, x in enumerate((-5.6, -3.4, -1.2, 1.0, 3.2, 5.4)):
            cyl(f"tree_trunk_{side}_{i}", (x, y + 0.9, 0.8), 0.09, 0.09, 1.2, trunk, verts=6)
            sph(f"tree_leaf_{side}_{i}", (x, y + 0.9, 1.6), 0.55, leaf, seg=8, ring=6)
    # 两座桥
    for i, x in enumerate((-2.6, 2.8)):
        box(f"bridge_deck_{i}", (x, 0, 0.75), (0.7, 5.6, 0.18), bridge)
        for j, y in enumerate((-2.2, 0.0, 2.2)):
            cyl(f"bridge_pier_{i}_{j}", (x, y, 0.35), 0.12, 0.12, 0.7, bridge, verts=6)


# ---------------- 城市全景沙盘 ----------------
def build_sandtable():
    base = make_mat("base", "2c3746", rough=0.8)
    lawn = make_mat("lawn", "5d8a4e", rough=1)
    road = make_mat("road", "4a4f57", rough=0.9)
    water = make_mat("water", "4fa9c9", rough=0.2, metallic=0.15)
    b1 = make_mat("b1", "9aa7b8", rough=0.8)
    b2 = make_mat("b2", "d8dde3", rough=0.8)
    b3 = make_mat("b3", "c9a878", rough=0.85)
    tower = make_mat("tower", "8fa3bd", rough=0.5, metallic=0.35)

    # 沙盘底座
    box("plinth", (0, 0, 0.2), (12.0, 8.0, 0.4), base)
    # 草地底盘
    box("lawn", (0, 0, 0.45), (11.2, 7.2, 0.1), lawn)
    # 主干路十字
    box("road_ns", (0, 0, 0.52), (1.2, 7.2, 0.06), road)
    box("road_ew", (0, 0.2, 0.52), (11.2, 1.2, 0.06), road)
    # 河道（东北角斜带）
    box("river", (2.4, -2.4, 0.5), (6.0, 1.2, 0.1), water)
    # 四个片区建筑群：低层、中高层、商业、站点
    blocks = [
        (-3.6, 2.6, b1), (-1.6, 2.6, b2), (1.8, 2.8, b3), (4.2, 2.6, b1),
        (-3.8, 0.8, b2), (3.8, 0.2, b2), (-3.4, -1.8, b3), (1.0, -1.7, b1),
        (4.4, -2.0, b2), (-1.4, -3.0, b1),
    ]
    for i, (x, y, mat) in enumerate(blocks):
        h = 0.9 + (i % 4) * 0.35
        box(f"block_{i}", (x, y, 0.5 + h / 2), (1.0, 1.0, h), mat)
    # 中央电视塔（复用龙源湖造型的简化版）
    cyl("tv_shaft", (0.4, 0.2, 2.2), 0.3, 0.22, 3.4, tower, verts=10)
    sph("tv_cabin", (0.4, 0.2, 4.0), 0.42, water)
    # 站点：小站房 + 轨道
    box("station", (-4.6, -3.2, 0.9), (1.6, 0.9, 0.9), b2)
    box("rail", (-4.6, -2.4, 0.5), (3.2, 0.25, 0.1), road)


BUILDERS = {
    "filmcity": build_filmcity,
    "jiaozuostation": build_station,
    "longyuanhu": build_tvtower,
    "fengshanzhen": build_needle,
    "yuntaishan": build_yuntaishan,
    "qingtianhe": build_qingtianhe,
    "shennongshan": build_shennongshan,
    "dashahe": build_dashahe,
    "city-sandtable": build_sandtable,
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
