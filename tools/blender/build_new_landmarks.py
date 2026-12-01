"""
为 5 个新增实景子地图补充低多边形标志性模型。

用法：
  E:\\blender\\blender.exe --background --python tools/blender/build_new_landmarks.py

输出到 public/models/landmarks：
  fenglinxia.glb   翡翠湖、峡谷断崖、观景台与游船
  qinglongxia.glb  峡谷双崖、拱桥、河水与瀑布
  chenjiagou.glb   太极祖祠门楼、正殿与太极 emblem
  jiayingguan.glb  红墙黄瓦宫门、三孔门洞与正殿
  xidajing.glb     矿井井架、天轮、砖房、烟囱与红旗

所有模型底座 z=0，由 three 侧按地形中心高度抬升。
"""
import bpy
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from build_landmarks import (  # noqa: E402
    make_mat,
    clear_scene,
    box,
    cyl,
    sph,
    hip_roof,
    apply_bevels,
    cone,
)


def build_fenglinxia():
    stone = make_mat("stone", "8a7a62", rough=0.92)
    rock = make_mat("rock", "756046", rough=0.95)
    green = make_mat("green", "4d7a45", rough=1.0)
    water = make_mat("water", "2fb3a6", rough=0.22, metallic=0.18)
    foam = make_mat("foam", "dff7f2", rough=0.5)
    deck = make_mat("deck", "6b5a48", rough=0.9)
    boat = make_mat("boat", "e8e1cf", rough=0.7)

    # 湖盆
    box("base", (0, 0, 0.18), (5.8, 4.4, 0.36), stone)
    box("shore", (0, -0.6, 0.38), (5.2, 3.0, 0.08), green)

    # 后方三座峰，围出湖湾
    cone("peak_main", (0.0, 1.5, 2.3), 2.1, 4.6, rock, verts=9, squash=(1.05, 0.75))
    cone("peak_left", (-2.25, 1.0, 1.8), 1.55, 3.4, rock, verts=8, squash=(1.0, 0.75))
    cone("peak_right", (2.35, 1.15, 1.55), 1.4, 2.9, green, verts=8, squash=(1.1, 0.7))
    cone("slope_left", (-2.35, -1.35, 0.55), 1.25, 1.0, green, verts=8, squash=(1.3, 0.6))

    # 翡翠湖（横向椭圆，压在湖湾前沿）
    lake = cyl("lake", (0.1, -1.05, 0.42), 2.0, 2.0, 0.1, water, verts=24)
    lake.scale.x = 1.45
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 湖上游船
    box("boat_hull", (1.05, -1.45, 0.62), (1.35, 0.5, 0.22), boat, bevel=0.04)
    box("boat_cabin", (0.9, -1.45, 0.93), (0.62, 0.4, 0.4), boat, bevel=0.03)
    cyl("boat_mast", (1.45, -1.45, 1.1), 0.04, 0.04, 0.65, deck, verts=6)

    # 观景木栈道与栏杆
    box("boardwalk", (-1.55, -2.75, 0.58), (2.5, 0.75, 0.14), deck)
    for i, x in enumerate((-2.5, -1.95, -1.4, -0.85, -0.3)):
        cyl(f"rail_{i}", (x, -3.08, 0.98), 0.05, 0.05, 0.8, deck, verts=6)
    box("rail_top", (-1.4, -3.08, 1.36), (2.4, 0.07, 0.07), deck)

    # 瀑布从主峰落入湖面
    box("fall", (0.4, 0.15, 2.2), (0.38, 0.06, 1.6), foam)
    cyl("pool", (0.4, -0.55, 0.48), 0.52, 0.52, 0.1, water, verts=12)


def build_qinglongxia():
    rock = make_mat("rock", "6d5a45", rough=0.95)
    green = make_mat("green", "3f6f49", rough=1.0)
    water = make_mat("water", "2f9fb5", rough=0.2, metallic=0.18)
    foam = make_mat("foam", "e2f4f4", rough=0.45)
    bridge = make_mat("bridge", "b54a37", rough=0.75)
    wood = make_mat("wood", "7b5a3e", rough=0.9)
    steel = make_mat("steel", "9aa7b8", rough=0.55, metallic=0.3)

    # 两侧崖壁（中间留出峡谷）
    cone("cliff_l", (-3.0, 0.5, 2.3), 1.8, 4.6, rock, verts=8, squash=(0.95, 0.8))
    cone("cliff_r", (3.0, 0.5, 2.0), 1.7, 4.0, rock, verts=8, squash=(0.95, 0.8))
    cone("ridge_l", (-1.8, 2.5, 1.35), 1.2, 2.4, green, verts=7, squash=(1.2, 0.7))
    cone("ridge_r", (1.8, 2.5, 1.35), 1.2, 2.4, green, verts=7, squash=(1.2, 0.7))

    # 谷底河道
    box("river", (0, -1.4, 0.18), (6.8, 1.8, 0.28), water)
    box("river_bank_l", (-3.0, -0.8, 0.32), (1.6, 0.9, 0.5), green)
    box("river_bank_r", (3.0, -0.8, 0.32), (1.6, 0.9, 0.5), green)

    # 横跨峡谷的拱桥（桥面 + 两段拱梁 + 栏杆）
    box("deck", (0, -1.2, 3.35), (6.2, 1.0, 0.18), wood)
    for i, x in enumerate((-2.5, -1.5, -0.5, 0.5, 1.5, 2.5)):
        cyl(f"post_{i}", (x, -1.2, 4.0), 0.07, 0.07, 1.35, bridge, verts=6)
    box("rail_l", (-1.5, -1.2, 4.7), (3.0, 0.08, 0.08), bridge)
    box("rail_r", (1.5, -1.2, 4.7), (3.0, 0.08, 0.08), bridge)
    box("arch_beam_l", (-1.7, -1.2, 2.65), (2.3, 0.14, 0.3), bridge)
    box("arch_beam_r", (1.7, -1.2, 2.65), (2.3, 0.14, 0.3), bridge)

    # 桥头石台
    for side, x in (("L", -2.9), ("R", 2.9)):
        box(f"abutment_{side}", (x, -1.2, 2.95), (1.1, 1.5, 0.5), rock)

    # 崖壁瀑布与水潭
    box("fall", (2.40, 1.5, 1.9), (0.32, 0.06, 2.1), foam)
    cyl("pool", (2.40, -0.7, 0.36), 0.72, 0.72, 0.14, water, verts=16)

    # 桥面观景栏杆
    for i, x in enumerate((-1.5, -0.5, 0.5, 1.5)):
        cyl(f"deck_post_{i}", (x, -1.9, 4.0), 0.05, 0.05, 1.0, steel, verts=6)
    box("deck_rail", (0, -1.9, 4.5), (3.2, 0.06, 0.06), steel)


def build_chenjiagou():
    red = make_mat("red", "8f3328", rough=0.85)
    dark = make_mat("dark", "26303a", rough=0.8)
    tile = make_mat("tile", "39424d", rough=0.9)
    wall = make_mat("wall", "c9b28c", rough=0.9)
    stone = make_mat("stone", "b8b0a2", rough=0.9)
    white = make_mat("white", "e8e2d6", rough=0.8)

    # 祖祠台基
    box("platform", (0, 0, 0.3), (6.4, 4.4, 0.6), stone)
    box("court", (0, 0.2, 0.62), (5.0, 3.0, 0.08), wall)

    # 正殿
    box("hall", (0, 1.0, 1.8), (3.6, 2.1, 2.4), red)
    hip_roof("hall_roof", (0, 1.0, 3.2), 2.25, 1.0, tile)
    for i, x in enumerate((-1.4, -0.7, 0.0, 0.7, 1.4)):
        cyl(f"hall_col_{i}", (x, -0.1, 1.75), 0.13, 0.13, 1.9, red, verts=8)

    # 门楼
    for side, x in (("L", -1.4), ("R", 1.4)):
        cyl(f"gate_col_{side}", (x, -2.2, 2.0), 0.18, 0.18, 2.2, red, verts=8)
    box("gate_beam", (0, -2.2, 2.95), (3.4, 0.4, 0.45), red)
    hip_roof("gate_roof", (0, -2.2, 3.5), 1.9, 0.75, tile)

    # 太极 emblem：黑色圆盘 + 白色外环 + 阴阳点
    disc = cyl("taiji", (0, -2.48, 2.35), 0.55, 0.55, 0.12, dark, verts=24,
               rot=(math.radians(90), 0, 0))
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.58, minor_radius=0.05, major_segments=24, minor_segments=5,
        location=(0, -2.55, 2.35), rotation=(math.radians(90), 0, 0),
    )
    ring = bpy.context.active_object
    ring.name = "taiji_ring"
    ring.data.materials.append(white)
    sph("taiji_white", (0.2, -2.56, 2.35), 0.1, white, seg=10, ring=8)
    sph("taiji_black", (-0.2, -2.56, 2.35), 0.1, dark, seg=10, ring=8)

    # 两侧院墙
    for side, x in (("L", -3.1), ("R", 3.1)):
        box(f"wall_{side}", (x, 0.8, 1.2), (0.5, 2.8, 1.2), wall)
        hip_roof(f"wall_roof_{side}", (x, 0.8, 1.9), 0.7, 0.5, tile)


def build_jiayingguan():
    red = make_mat("red", "9e3428", rough=0.82)
    gold = make_mat("gold", "d8b24a", rough=0.55)
    dark = make_mat("dark", "2c2520", rough=0.85)
    stone = make_mat("stone", "b6b0a1", rough=0.9)
    wall = make_mat("wall", "c7a878", rough=0.9)

    # 台基与红墙
    box("platform", (0, 0, 0.3), (6.8, 4.4, 0.6), stone)
    box("wall_main", (0, 0.4, 1.5), (5.2, 2.4, 2.0), red)

    # 三孔门洞（深色门板）
    for i, x in enumerate((-1.8, 0.0, 1.8)):
        box(f"door_{i}", (x, -0.85, 1.2), (0.9, 0.12, 1.4), dark)
        for side, dx in (("L", -0.55), ("R", 0.55)):
            cyl(f"door_col_{i}_{side}", (x + dx, -1.0, 1.25), 0.09, 0.09, 1.7, red, verts=6)

    # 门楼重檐与黄瓦
    box("gate_beam", (0, -1.0, 2.65), (5.4, 0.5, 0.45), red)
    hip_roof("gate_roof", (0, -1.0, 3.2), 2.8, 0.9, gold)
    box("gate_ridge", (0, -1.0, 3.7), (2.0, 0.22, 0.22), dark, bevel=0.02)

    # 正殿
    box("hall", (0, 1.2, 1.9), (3.6, 2.0, 2.4), wall)
    hip_roof("hall_roof", (0, 1.2, 3.3), 2.25, 1.0, gold)
    for i, x in enumerate((-1.4, -0.7, 0.0, 0.7, 1.4)):
        cyl(f"hall_col_{i}", (x, 0.0, 1.8), 0.13, 0.13, 1.9, red, verts=8)

    # 门前石狮（简化体块）
    for side, x in (("L", -2.6), ("R", 2.6)):
        box(f"lion_base_{side}", (x, -2.2, 0.45), (0.7, 0.7, 0.3), stone)
        sph(f"lion_{side}", (x, -2.2, 0.95), 0.35, stone, seg=10, ring=8)

    # 两侧红墙延伸
    for side, x in (("L", -3.3), ("R", 3.3)):
        box(f"wing_{side}", (x, 0.6, 1.1), (0.5, 3.0, 1.4), red)
        hip_roof(f"wing_roof_{side}", (x, 0.6, 1.9), 0.7, 0.45, gold)


def build_xidajing():
    steel = make_mat("steel", "4b5563", rough=0.55, metallic=0.35)
    dark = make_mat("dark", "26303a", rough=0.7)
    brick = make_mat("brick", "8a5a44", rough=0.95)
    red = make_mat("red", "b3352f", rough=0.8)
    stone = make_mat("stone", "9a9284", rough=0.9)
    cable = make_mat("cable", "1c232b", rough=0.8)

    # 工业场地
    box("yard", (0, 0, 0.2), (8.0, 5.4, 0.4), stone)

    # 砖砌绞车房
    box("brick_house", (-2.0, 1.1, 1.1), (3.2, 2.4, 2.0), brick)
    box("house_roof", (-2.0, 1.1, 2.15), (3.5, 2.6, 0.2), dark)
    box("house_window", (-1.2, -0.12, 1.35), (1.2, 0.08, 0.7), dark)

    # 烟囱
    cyl("chimney", (-2.8, 2.0, 2.6), 0.3, 0.22, 4.4, brick, verts=12)
    cyl("chimney_cap", (-2.8, 2.0, 4.85), 0.4, 0.4, 0.18, dark, verts=12)

    # 井架四柱与横撑
    for i, (x, y) in enumerate(((-1.0, -0.7), (1.0, -0.7), (-1.0, 0.7), (1.0, 0.7))):
        cyl(f"leg_{i}", (0.8 + x, y, 2.2), 0.12, 0.12, 4.4, steel, verts=6)
    for i, z in enumerate((1.2, 2.4, 3.6)):
        box(f"brace_x_{i}", (0.8, -0.7, z), (2.3, 0.08, 0.08), steel)
        box(f"brace_y_{i}", (0.8, 0.7, z), (2.3, 0.08, 0.08), steel)
    box("head_platform", (0.8, 0, 4.45), (2.2, 1.6, 0.18), steel)

    # 天轮（竖直圆环）与钢丝绳
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.72, minor_radius=0.1, major_segments=20, minor_segments=6,
        location=(0.8, 0, 4.95), rotation=(math.radians(90), 0, 0),
    )
    wheel = bpy.context.active_object
    wheel.name = "wheel"
    wheel.data.materials.append(red)
    cyl("wheel_hub", (0.8, 0, 4.95), 0.14, 0.14, 0.2, dark, verts=8,
        rot=(math.radians(90), 0, 0))
    box("rope", (0.8, 0, 4.0), (0.04, 0.04, 1.8), cable)

    # 红旗
    cyl("flag_pole", (2.9, -1.6, 2.4), 0.06, 0.06, 4.8, steel, verts=6)
    box("flag", (3.35, -1.6, 4.35), (0.9, 0.03, 0.6), red, bevel=0.01)


BUILDERS = {
    "fenglinxia": build_fenglinxia,
    "qinglongxia": build_qinglongxia,
    "chenjiagou": build_chenjiagou,
    "jiayingguan": build_jiayingguan,
    "xidajing": build_xidajing,
}


def main():
    outdir = os.path.join(os.path.dirname(__file__), "..", "..", "public", "models", "landmarks")
    outdir = os.path.abspath(outdir)
    os.makedirs(outdir, exist_ok=True)
    for name, fn in BUILDERS.items():
        clear_scene()
        fn()
        apply_bevels()
        out = os.path.join(outdir, f"{name}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out,
            export_format="GLB",
            export_apply=True,
            use_selection=False,
        )
        print("GLB_EXPORTED", out)
    print("NEW_LANDMARKS_DONE", len(BUILDERS))


if __name__ == "__main__":
    main()
