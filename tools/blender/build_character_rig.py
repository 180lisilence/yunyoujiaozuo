"""
Blender 无头绑骨脚本：低多边形卡通角色 + 骨架 + 四动作动画，导出带动画 GLB。

用法：
  blender --background --python build_character_rig.py -- \
    --cloth 4ea1ff --accent ffd166 --out /abs/student.glb --name student

骨架：hips / spine / head / armL / armR / legL / legR（Blender Z-up，脚底 z=0）。
分件网格挂到对应骨头并刷整块归属权重（顶点组 1.0），加 Armature 修改器。
四动作 idle / walk / run / jump 各成一条 Action，挂到独立 NLA Track，
导出时按 NLA_TRACKS 拆成 glTF 动画剪辑；剪辑名小写，对齐 Player.ts 状态机。
"""
import bpy
import sys
import argparse
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--cloth", default="4ea1ff")
    p.add_argument("--accent", default="ffd166")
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

    arm = build_armature()

    legL = cube("legL", (-0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
    legR = cube("legR", (0.22, 0, 0.36), (0.22, 0.26, 0.72), accent)
    shoeL = cube("shoeL", (-0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe, bevel=0.03)
    shoeR = cube("shoeR", (0.22, 0.04, 0.07), (0.24, 0.34, 0.14), shoe, bevel=0.03)
    torso = cube("torso", (0, 0, 1.18), (0.86, 0.52, 0.82), cloth)
    armL = cube("armL", (-0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
    armR = cube("armR", (0.55, 0, 1.15), (0.20, 0.22, 0.70), cloth)
    head = sphere("head", (0, 0, 1.98), 0.36, skin)
    hair = sphere("hair", (0, 0, 2.14), 0.37, hair, zscale=0.65)
    eyeL = sphere("eyeL", (-0.13, 0.31, 1.96), 0.045, shoe, segments=8, rings=6)
    eyeR = sphere("eyeR", (0.13, 0.31, 1.96), 0.045, shoe, segments=8, rings=6)
    pack = cube("pack", (0, -0.42, 1.2), (0.55, 0.28, 0.70), accent)

    attach(legL, arm, "legL")
    attach(legR, arm, "legR")
    attach(shoeL, arm, "legL")
    attach(shoeR, arm, "legR")
    attach(torso, arm, "spine")
    attach(pack, arm, "spine")
    attach(armL, arm, "armL")
    attach(armR, arm, "armR")
    attach(head, arm, "head")
    attach(hair, arm, "head")
    attach(eyeL, arm, "head")
    attach(eyeR, arm, "head")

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
    print("RIG_READY", a.name, "bones=", len(BONES), "actions=", len(actions))
    return arm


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


main()
