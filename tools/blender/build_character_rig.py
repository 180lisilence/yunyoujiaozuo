"""
Blender 无头绑骨脚本：Q 版卡通角色 + 骨架 + 四动作动画，导出带动画 GLB。

用法：
  blender --background --python build_character_rig.py -- \
    --role student --cloth 4ea1ff --accent ffd166 --skin f2c9a0 --hair 3a2a20 --shoe 4ea1ff \
    --out /abs/student.glb --name student

骨架：hips / spine / head / armL / armR / legL / legR（Blender Z-up，脚底 z=0）。
分件网格挂到对应骨头并刷整块归属权重（顶点组 1.0），加 Armature 修改器。
四动作 idle / walk / run / jump 各成一条 Action，挂到独立 NLA Track，
导出时按 NLA_TRACKS 拆成 glTF 动画剪辑；剪辑名小写，对齐 Player.ts 状态机。

--role 决定下装、帽型与专属配饰：student 卫衣短裤挎包 / guide 夹克遮阳帽工牌 /
traveler 冲锋衣工装裤大背囊。
"""
import bpy
import sys
import argparse
import math
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--role", default="student", choices=["student", "guide", "traveler"])
    p.add_argument("--cloth", default="4ea1ff")
    p.add_argument("--accent", default="ffd166")
    p.add_argument("--skin", default="f2c9a0")
    p.add_argument("--hair", default="3a2a20")
    p.add_argument("--shoe", default="4ea1ff")
    p.add_argument("--out", required=True)
    p.add_argument("--name", default="character")
    return p.parse_args(argv)


def hex_rgb(h):
    h = h.lstrip("#").lstrip("0x")
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255)


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, hexstr, rough=0.85, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    lin = tuple(_srgb_to_linear(c) for c in hex_rgb(hexstr))
    bsdf.inputs["Base Color"].default_value = (*lin, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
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


def sphere(name, loc, radius, mat, zscale=1.0, segments=14, rings=10, yscale=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(
        radius=radius, location=loc, segments=segments, ring_count=rings
    )
    o = bpy.context.active_object
    o.name = name
    o.scale.z = zscale
    o.scale.y = yscale
    o.data.materials.append(mat)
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


# ---- 骨架 ----
BONES = [
    ("hips", (0, 0, 0.72), (0, 0, 0.9), None),
    ("spine", (0, 0, 0.9), (0, 0, 1.25), "hips"),
    ("head", (0, 0, 1.25), (0, 0, 1.62), "spine"),
    ("armL", (-0.55, 0, 1.45), (-0.55, 0, 1.0), "spine"),
    ("armR", (0.55, 0, 1.45), (0.55, 0, 1.0), "spine"),
    ("legL", (-0.22, 0, 0.72), (-0.22, 0, 0.1), "hips"),
    ("legR", (0.22, 0, 0.72), (0.22, 0, 0.1), "hips"),
]


def build_armature():
    data = bpy.data.armatures.new("rig")
    arm = bpy.data.objects.new("armature", data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = data.edit_bones
    for name, head, tail, parent in BONES:
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
    bpy.ops.object.mode_set(mode="POSE")
    return arm


def attach(mesh, arm, bone_name):
    """网格挂骨：整块顶点组归属 1.0，加 Armature 修改器，保持世界初始位姿。"""
    mesh.parent = arm
    mesh.parent_type = "BONE"
    mesh.parent_bone = bone_name
    bone = arm.pose.bones[bone_name]
    mesh.matrix_parent_inverse = arm.matrix_world.inverted() @ bone.matrix.inverted()
    vg = mesh.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(mesh.data.vertices))), 1.0, "REPLACE")
    mod = mesh.modifiers.new("armature", "ARMATURE")
    mod.object = arm


# ---- 动画关键帧（对象级 keyframe_insert，兼容新旧动画 API） ----
def _reset(arm):
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)


def _key_rot(arm, bone, frames, xs):
    pb = arm.pose.bones[bone]
    for f, v in zip(frames, xs):
        pb.rotation_euler = (v, 0, 0)
        pb.keyframe_insert("rotation_euler", frame=f)


def _key_loc(arm, bone, frames, zs):
    pb = arm.pose.bones[bone]
    for f, v in zip(frames, zs):
        pb.location = (0, 0, v)
        pb.keyframe_insert("location", frame=f)


def build_actions(arm):
    arm.animation_data_clear()
    arm.animation_data_create()

    idle_f = [1, 19, 38]
    walk_f = [1, 7, 13, 19, 22]
    run_f = [1, 4, 8, 11, 14]
    jump_f = [1, 5, 15, 19]

    defs = [
        ("idle", lambda: (
            _key_loc(arm, "hips", idle_f, [0, 0.02, 0]),
            _key_rot(arm, "armL", idle_f, [0, -0.05, 0]),
            _key_rot(arm, "armR", idle_f, [0, 0.05, 0]),
        )),
        ("walk", lambda: (
            _key_rot(arm, "legL", walk_f, [0, 0.38, 0, -0.38, 0]),
            _key_rot(arm, "legR", walk_f, [0, -0.38, 0, 0.38, 0]),
            _key_rot(arm, "armL", walk_f, [0, -0.38, 0, 0.38, 0]),
            _key_rot(arm, "armR", walk_f, [0, 0.38, 0, -0.38, 0]),
            _key_loc(arm, "hips", walk_f, [0, 0.05, 0, 0.05, 0]),
        )),
        ("run", lambda: (
            _key_rot(arm, "legL", run_f, [0, 0.55, 0, -0.55, 0]),
            _key_rot(arm, "legR", run_f, [0, -0.55, 0, 0.55, 0]),
            _key_rot(arm, "armL", run_f, [0, -0.55, 0, 0.55, 0]),
            _key_rot(arm, "armR", run_f, [0, 0.55, 0, -0.55, 0]),
            _key_loc(arm, "hips", run_f, [0, 0.07, 0, 0.07, 0]),
        )),
        ("jump", lambda: (
            _key_rot(arm, "legL", jump_f, [0, -0.5, -0.5, 0]),
            _key_rot(arm, "legR", jump_f, [0, -0.35, -0.35, 0]),
            _key_rot(arm, "armL", jump_f, [0, -0.9, -0.9, 0]),
            _key_rot(arm, "armR", jump_f, [0, -0.9, -0.9, 0]),
            _key_loc(arm, "hips", jump_f, [0, 0.15, 0.15, 0]),
        )),
    ]

    actions = []
    for name, fill in defs:
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        _reset(arm)
        fill()
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, act)
        actions.append(act)

    arm.animation_data.action = None
    return actions


def build(a):
    cloth = make_mat("cloth", a.cloth)
    accent = make_mat("accent", a.accent)
    skin = make_mat("skin", a.skin)
    hair = make_mat("hair", a.hair)
    shoe = make_mat("shoe", a.shoe)
    white = make_mat("white", "f2f2f2")
    dark = make_mat("dark", "33383f")
    pink = make_mat("blush", "f2a79a")

    arm = build_armature()

    long_pants = a.role == "traveler"

    # ---- 腿：大腿 / 小腿 / 鞋 ----
    for side, sx, bone in (("L", -0.22, "legL"), ("R", 0.22, "legR")):
        thigh = cube(f"thigh{side}", (sx, 0, 0.93), (0.24, 0.26, 0.42), accent, bevel=0.05)
        shin_mat = accent if long_pants else skin
        shin = cube(f"shin{side}", (sx, 0, 0.47), (0.22, 0.24, 0.5), shin_mat, bevel=0.05)
        foot = cube(f"shoe{side}", (sx, 0.05, 0.11), (0.26, 0.36, 0.22), shoe, bevel=0.06)
        attach(thigh, arm, bone)
        attach(shin, arm, bone)
        attach(foot, arm, bone)

    # ---- 躯干上衣 ----
    torso = cube("torso", (0, 0, 1.42), (0.92, 0.56, 0.62), cloth, bevel=0.08)
    attach(torso, arm, "spine")
    # 内搭领口（向导白衬衫露出）
    if a.role == "guide":
        collar = cube("collar", (0, 0.02, 1.72), (0.3, 0.4, 0.12), white, bevel=0.03)
        attach(collar, arm, "spine")

    # ---- 手臂：上臂袖 / 前臂 / 手 ----
    for side, sx, bone in (("L", -0.6, "armL"), ("R", 0.6, "armR")):
        upper = cube(f"armUp{side}", (sx, 0, 1.38), (0.22, 0.24, 0.46), cloth, bevel=0.06)
        fore = cube(f"armFore{side}", (sx, 0, 1.08), (0.2, 0.22, 0.32), cloth if a.role != "guide" else cloth, bevel=0.05)
        hand = sphere(f"hand{side}", (sx, 0.02, 0.88), 0.11, skin, segments=10, rings=8)
        attach(upper, arm, bone)
        attach(fore, arm, bone)
        attach(hand, arm, bone)

    # ---- 头 / 耳 / 五官 ----
    skull = sphere("head", (0, 0, 2.0), 0.34, skin, zscale=0.96, yscale=0.94)
    attach(skull, arm, "head")
    for side, sx in (("L", -0.33), ("R", 0.33)):
        ear = sphere(f"ear{side}", (sx, 0, 2.0), 0.09, skin, segments=10, rings=8)
        attach(ear, arm, "head")
    for side, sx in (("L", -0.13), ("R", 0.13)):
        eye = sphere(f"eye{side}", (sx, 0.30, 2.03), 0.085, white, segments=10, rings=8)
        pupil = sphere(f"pupil{side}", (sx, 0.36, 2.03), 0.045, dark, segments=8, rings=6)
        brow = cube(f"brow{side}", (sx, 0.30, 2.16), (0.14, 0.04, 0.04), hair, bevel=0.01)
        attach(eye, arm, "head")
        attach(pupil, arm, "head")
        attach(brow, arm, "head")
        blush = sphere(f"blush{side}", (sx * 1.7, 0.28, 1.95), 0.06, pink, segments=8, rings=6)
        attach(blush, arm, "head")
    nose = sphere("nose", (0, 0.33, 1.98), 0.05, skin, segments=8, rings=6)
    mouth = cube("mouth", (0, 0.31, 1.90), (0.12, 0.03, 0.03), dark, bevel=0.01)
    attach(nose, arm, "head")
    attach(mouth, arm, "head")

    build_hair(a, arm, hair)
    build_accessories(a, arm, cloth, accent, skin, hair, shoe, white, dark)

    # 固化倒角修改器，圆角写进网格，减小 GLB 体积
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.modifiers:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for m in list(o.modifiers):
                if m.type == "BEVEL":
                    bpy.ops.object.modifier_apply(modifier=m.name)

    actions = build_actions(arm)
    print("RIG_READY", a.name, "role=", a.role, "bones=", len(BONES), "actions=", len(actions))
    return arm


def build_hair(a, arm, hair):
    """发型：student 刺猬短发（发壳 + 刘海 + 鬓角）；戴帽角色只露两侧鬓发。"""
    if a.role == "student":
        cap = sphere("hairCap", (0, -0.03, 2.12), 0.35, hair, zscale=0.78, yscale=0.95)
        attach(cap, arm, "head")
        for i, sx in enumerate((-0.16, 0, 0.16)):
            bang = cube(f"bang{i}", (sx, 0.27, 2.14), (0.13, 0.1, 0.16), hair, bevel=0.03)
            bang.rotation_euler.x = math.radians(-12)
            attach(bang, arm, "head")
        for side, sx in (("L", -0.3), ("R", 0.3)):
            side_h = sphere(f"hair{side}", (sx, -0.02, 1.98), 0.1, hair, segments=8, rings=6)
            attach(side_h, arm, "head")
        # 头顶尖刺
        for i, sx in enumerate((-0.14, 0, 0.14)):
            spike = cyl(f"spike{i}", (sx, -0.02, 2.42), 0.06, 0.01, 0.16, hair, verts=6)
            attach(spike, arm, "head")
    else:
        for side, sx in (("L", -0.3), ("R", 0.3)):
            side_h = sphere(f"hair{side}", (sx, -0.02, 1.98), 0.1, hair, segments=8, rings=6)
            attach(side_h, arm, "head")


def build_accessories(a, arm, cloth, accent, skin, hair, shoe, white, dark):
    """角色专属帽型与配饰（静态贴身件，不挂骨）。"""
    if a.role == "student":
        # 卫衣帽兜（头后扁球）
        hood = sphere("hood", (0, -0.12, 2.06), 0.3, cloth, zscale=0.9, yscale=0.8)
        # 斜挎带（右肩到左胯）
        strap = cube("strap", (0.12, 0.1, 1.45), (0.08, 0.1, 0.9), dark, bevel=0.02)
        strap.rotation_euler.y = math.radians(28)
        # 黄色斜挎小包（左胯）
        bag = cube("bag", (-0.3, 0.12, 1.2), (0.3, 0.16, 0.34), accent, bevel=0.05)

    elif a.role == "guide":
        # 宽檐遮阳帽（压在头顶，挂头骨随头变换）
        brim = cyl("hatBrim", (0, 0, 2.2), 0.52, 0.52, 0.05, white, verts=16)
        crown = sphere("hatCrown", (0, 0, 2.28), 0.37, white, zscale=0.55)
        band = cyl("hatBand", (0, 0, 2.24), 0.36, 0.36, 0.07, accent, verts=16)
        attach(brim, arm, "head")
        attach(crown, arm, "head")
        attach(band, arm, "head")
        # 工牌 + 挂绳
        lanyard = cube("lanyard", (0.1, 0.28, 1.55), (0.05, 0.04, 0.4), dark, bevel=0.01)
        badge = cube("badge", (0.1, 0.3, 1.42), (0.16, 0.03, 0.22), white, bevel=0.02)
        # 深灰斜挎包（贴左胯）
        bag = cube("bag", (-0.3, 0.1, 1.22), (0.28, 0.16, 0.34), dark, bevel=0.05)

    elif a.role == "traveler":
        # 棒球帽：半球帽顶 + 前帽檐（挂头骨）
        cap = sphere("cap", (0, 0, 2.22), 0.37, cloth, zscale=0.55)
        visor = cube("visor", (0, 0.3, 2.16), (0.3, 0.22, 0.05), cloth, bevel=0.02)
        attach(cap, arm, "head")
        attach(visor, arm, "head")
        # 大背囊
        pack = cube("pack", (0, -0.34, 1.5), (0.6, 0.34, 0.85), dark, bevel=0.08)
        pocket = cube("packPocket", (0, -0.55, 1.35), (0.36, 0.12, 0.3), dark, bevel=0.04)
        # 侧挂水壶
        bottle = cyl("bottle", (-0.36, -0.2, 1.4), 0.09, 0.09, 0.3, white, verts=8)
        # 腰带
        belt = cube("belt", (0, 0, 1.16), (0.86, 0.54, 0.1), dark, bevel=0.02)
        # 墨镜挂脖（领口前）
        for side, sx in (("L", -0.12), ("R", 0.12)):
            lens = sphere(f"glasses{side}", (sx, 0.3, 1.78), 0.09, dark, segments=10, rings=8)
            attach(lens, arm, "spine")
        bridge = cube("glassesBridge", (0, 0.3, 1.78), (0.1, 0.03, 0.03), dark, bevel=0.01)
        attach(bridge, arm, "spine")


def main():
    a = parse_args()
    clear_scene()
    build(a)
    bpy.ops.export_scene.gltf(
        filepath=a.out,
        export_format="GLB",
        export_animation_mode="NLA_TRACKS",
        export_apply=True,
        use_selection=False,
    )
    print("GLB_EXPORTED", a.out)


if __name__ == "__main__":
    main()
