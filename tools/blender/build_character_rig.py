"""
Blender 无头绑骨脚本：Q 版写实卡通角色 + 骨架 + 四动作动画，导出带动画 GLB。

比例对齐参考图：约 5 头身（总高 2.3，头高 0.46），全部用平滑曲面体积
（loft 放样管 / 圆角块 / 球体 / 圆环），不再用硬方块。
骨架：hips / spine / head / armL / armR / legL / legR（Z-up，脚底 z=0）。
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


def make_mat(name, hexstr, rough=0.72, metallic=0.0):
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


def smoothify(o):
    for p in o.data.polygons:
        p.use_smooth = True


# ---------- 几何构件 ----------
def loft(name, sections, mat, seg=26, xoff=0.0, cap_bottom=True, cap_top=True):
    """放样管：sections = [(z, rx, ry, yoff), ...]，生成平滑锥形体积。"""
    verts = []
    faces = []
    for sec in sections:
        z, rx, ry, yo = sec[0], sec[1], sec[2], sec[3]
        xc = sec[4] if len(sec) > 4 else xoff
        for i in range(seg):
            a = 2 * math.pi * i / seg
            verts.append((xc + rx * math.cos(a), yo + ry * math.sin(a), z))
    n = len(sections)
    for s in range(n - 1):
        for i in range(seg):
            j = (i + 1) % seg
            faces.append((s * seg + i, s * seg + j, (s + 1) * seg + j, (s + 1) * seg + i))
    if cap_bottom:
        faces.append(tuple(range(seg - 1, -1, -1)))
    if cap_top:
        base = (n - 1) * seg
        faces.append(tuple(base + i for i in range(seg)))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    smoothify(o)
    return o


def rbox(name, loc, size, mat, bevel=0.035, subsurf=1, rot=None):
    """圆角块：倒角 + 细分，得到软边体积。"""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot:
        o.rotation_euler = rot
    o.data.materials.append(mat)
    if bevel > 0:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = bevel
        m.segments = 2
    if subsurf > 0:
        m2 = o.modifiers.new("sub", "SUBSURF")
        m2.levels = subsurf
        m2.render_levels = subsurf
    smoothify(o)
    return o


def sphere(name, loc, radius, mat, zscale=1.0, yscale=1.0, xscale=1.0, segments=24, rings=16, rot=None):
    bpy.ops.mesh.primitive_uv_sphere_add(
        radius=radius, location=loc, segments=segments, ring_count=rings
    )
    o = bpy.context.active_object
    o.name = name
    o.scale = (xscale, yscale, zscale)
    if rot:
        o.rotation_euler = rot
    o.data.materials.append(mat)
    smoothify(o)
    return o


def cone(name, base, direction, r1, length, mat, r2=0.006, verts=10):
    """锥形发束：从 base 沿 direction 生长。"""
    d = Vector(direction)
    d.normalize()
    loc = Vector(base) + d * (length * 0.5)
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=length, location=loc
    )
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    o.data.materials.append(mat)
    smoothify(o)
    return o


def cyl(name, loc, r, depth, mat, verts=24, yscale=1.0, rot=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale.y = yscale
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    smoothify(o)
    return o


def torus(name, loc, major, minor, mat, yscale=1.0, rot=None):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor, location=loc,
        major_segments=28, minor_segments=10,
    )
    o = bpy.context.active_object
    o.name = name
    o.scale.y = yscale
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    smoothify(o)
    return o


# ---------- 骨架（5 头身比例） ----------
BONES = [
    ("hips", (0, 0, 1.08), (0, 0, 1.24), None),
    ("spine", (0, 0, 1.24), (0, 0, 1.74), "hips"),
    ("head", (0, 0, 1.74), (0, 0, 1.94), "spine"),
    ("armL", (-0.310, 0, 1.74), (-0.310, 0, 1.16), "spine"),
    ("armR", (0.310, 0, 1.74), (0.310, 0, 1.16), "spine"),
    ("legL", (-0.115, 0, 1.08), (-0.115, 0, 0.10), "hips"),
    ("legR", (0.115, 0, 1.08), (0.115, 0, 0.10), "hips"),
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
    """标准蒙皮：网格作为骨架对象的子级（不变换），整块权重 1.0 + Armature 修改器。
    不再用骨骼父子（会与 Armature 变形叠加导致分件错位）。"""
    mesh.parent = arm
    mesh.parent_type = "OBJECT"
    mesh.matrix_parent_inverse = arm.matrix_world.inverted()
    vg = mesh.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(mesh.data.vertices))), 1.0, "REPLACE")
    mod = mesh.modifiers.new("armature", "ARMATURE")
    mod.object = arm


# ---------- 动画 ----------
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
            _key_loc(arm, "hips", idle_f, [0, 0.015, 0]),
            _key_rot(arm, "armL", idle_f, [0, -0.05, 0]),
            _key_rot(arm, "armR", idle_f, [0, 0.05, 0]),
        )),
        ("walk", lambda: (
            _key_rot(arm, "legL", walk_f, [0, 0.42, 0, -0.42, 0]),
            _key_rot(arm, "legR", walk_f, [0, -0.42, 0, 0.42, 0]),
            _key_rot(arm, "armL", walk_f, [0, -0.42, 0, 0.42, 0]),
            _key_rot(arm, "armR", walk_f, [0, 0.42, 0, -0.42, 0]),
            _key_loc(arm, "hips", walk_f, [0, 0.045, 0, 0.045, 0]),
        )),
        ("run", lambda: (
            _key_rot(arm, "legL", run_f, [0, 0.62, 0, -0.62, 0]),
            _key_rot(arm, "legR", run_f, [0, -0.62, 0, 0.62, 0]),
            _key_rot(arm, "armL", run_f, [0, -0.62, 0, 0.62, 0]),
            _key_rot(arm, "armR", run_f, [0, 0.62, 0, -0.62, 0]),
            _key_loc(arm, "hips", run_f, [0, 0.06, 0, 0.06, 0]),
        )),
        ("jump", lambda: (
            _key_rot(arm, "legL", jump_f, [0, -0.5, -0.5, 0]),
            _key_rot(arm, "legR", jump_f, [0, -0.35, -0.35, 0]),
            _key_rot(arm, "armL", jump_f, [0, -0.9, -0.9, 0]),
            _key_rot(arm, "armR", jump_f, [0, 0.9, 0.9, 0]),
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


# ---------- 角色装配 ----------
def build_hand(side, sx, bone, arm, skin):
    """手掌 + 四指 + 拇指（整只手掌按 arm 骨刚性绑定）。"""
    px = sx * 1.045
    palm = rbox(f"palm{side}", (px, 0.006, 1.152), (0.076, 0.054, 0.098), skin,
                bevel=0.024, subsurf=1)
    attach(palm, arm, bone)
    for i, fx in enumerate((-0.026, -0.009, 0.009, 0.026)):
        finger = cyl(f"finger{side}{i}", (px + fx * (1 if sx > 0 else -1), 0.012, 1.070),
                     0.0110, 0.058, skin, verts=8)
        attach(finger, arm, bone)
        tip = sphere(f"fingertip{side}{i}", (px + fx * (1 if sx > 0 else -1), 0.012, 1.042),
                     0.0102, skin, segments=10, rings=8)
        attach(tip, arm, bone)
    thumb = cyl(f"thumb{side}", (px - 0.045 * (1 if sx > 0 else -1), 0.026, 1.140),
                0.0115, 0.056, skin, verts=8,
                rot=(math.radians(18), 0, math.radians(-26 if sx > 0 else 26)))
    attach(thumb, arm, bone)


def build(a):
    cloth = make_mat("cloth", a.cloth)
    accent = make_mat("accent", a.accent)
    skin = make_mat("skin", a.skin)
    hair = make_mat("hair", a.hair)
    shoe = make_mat("shoe", a.shoe)
    white = make_mat("white", "f4f4f4")
    dark = make_mat("dark", "2b2b2b")
    sole = make_mat("sole", "ece6d8")
    blush = make_mat("blush", "f0a08f")
    lip = make_mat("mouth", "a85450")

    if a.role == "guide":
        lower = make_mat("lower", "c8a878")   # 卡其短裤
    elif a.role == "traveler":
        lower = make_mat("lower", "35353b")   # 深灰工装裤
    else:
        lower = accent

    arm = build_armature()

    # ---- 躯干（外套） ----
    bulge = 1.06 if a.role == "student" else 1.0
    torso = loft("torso", [
        (1.05, 0.288 * bulge, 0.164 * bulge, 0.0),
        (1.12, 0.292 * bulge, 0.168 * bulge, 0.0),
        (1.34, 0.268 * bulge, 0.158 * bulge, 0.004),
        (1.52, 0.286 * bulge, 0.170 * bulge, 0.008),
        (1.63, 0.300 * bulge, 0.176 * bulge, 0.010),
        (1.72, 0.292 * bulge, 0.172 * bulge, 0.008),
        (1.78, 0.258 * bulge, 0.158 * bulge, 0.006),
        (1.825, 0.190 * bulge, 0.132 * bulge, 0.002),
        (1.865, 0.110, 0.100, 0.0),
        (1.895, 0.078, 0.078, 0.0),
    ], cloth)
    attach(torso, arm, "spine")

    neck = loft("neck", [(1.74, 0.072, 0.072, 0.0), (1.90, 0.078, 0.078, 0.004)], skin)
    attach(neck, arm, "head")

    # 下摆收口（罗纹边 + 褶皱条）
    hem = torus("hem", (0, 0.004, 1.06), 0.286 * bulge, 0.020, cloth, yscale=0.58)
    attach(hem, arm, "spine")
    for i, hz in enumerate((1.074, 1.088)):
        rib = torus(f"hemRib{i}", (0, 0.004, hz), 0.283 * bulge, 0.0075, cloth, yscale=0.58)
        attach(rib, arm, "spine")

    # 胯部（把躯干与腿连起来）
    pelvis = loft("pelvis", [
        (1.19, 0.250, 0.158, 0.0),
        (1.10, 0.258, 0.160, 0.0),
        (0.99, 0.235, 0.150, 0.0),
        (0.93, 0.205, 0.135, 0.0),
    ], lower)
    attach(pelvis, arm, "hips")

    # ---- 手臂：袖子一体 + 手 ----
    for side, sx, bone in (("L", -0.310, "armL"), ("R", 0.310, "armR")):
        cap = sphere(f"shoulder{side}", (sx * 0.92, 0.0, 1.715), 0.104, cloth,
                     yscale=0.96, zscale=0.94, segments=20, rings=14)
        attach(cap, arm, bone)
        sleeve = loft(f"sleeve{side}", [
            (1.72, 0.086, 0.086, 0.0, sx * 0.95),
            (1.62, 0.100, 0.100, 0.0, sx),
            (1.46, 0.086, 0.086, 0.0, sx * 1.01),
            (1.30, 0.070, 0.070, 0.0, sx * 1.02),
            (1.24, 0.064, 0.064, 0.0, sx * 1.03),
        ], cloth)
        attach(sleeve, arm, bone)
        pit = sphere(f"pit{side}", (sx * 0.80, 0.0, 1.50), 0.092, cloth,
                     yscale=0.92, zscale=1.6, segments=18, rings=12)
        attach(pit, arm, bone)
        cuff = torus(f"cuff{side}", (sx * 1.03, 0, 1.245), 0.068, 0.013, cloth, yscale=1.0)
        attach(cuff, arm, bone)
        hand = build_hand(side, sx, bone, arm, skin)

    # ---- 腿 ----
    for side, sx, bone in (("L", -0.115, "legL"), ("R", 0.115, "legR")):
        if a.role == "traveler":
            pant = loft(f"pant{side}", [
                (1.14, 0.132, 0.132, 0.0),
                (0.92, 0.126, 0.128, 0.0),
                (0.63, 0.106, 0.110, 0.0),
                (0.42, 0.100, 0.102, 0.0),
                (0.26, 0.092, 0.093, 0.0),
            ], lower, xoff=sx)
            attach(pant, arm, bone)
            # 高帮登山靴：外底 / 靴筒 / 靴口 / 鞋带
            sole_m = rbox(f"sole{side}", (sx, 0.058, 0.014), (0.170, 0.320, 0.028),
                          dark, bevel=0.012, subsurf=1)
            attach(sole_m, arm, bone)
            boot = rbox(f"boot{side}", (sx, 0.045, 0.135), (0.158, 0.302, 0.180),
                        shoe, bevel=0.05, subsurf=1)
            attach(boot, arm, bone)
            ankle = cyl(f"bootTop{side}", (sx, 0.010, 0.268), 0.089, 0.10, shoe, yscale=0.9)
            attach(ankle, arm, bone)
            boot_cuff = torus(f"bootCuff{side}", (sx, 0.008, 0.318), 0.090, 0.014, dark)
            attach(boot_cuff, arm, bone)
            for i, lz in enumerate((0.150, 0.190, 0.230)):
                lace = rbox(f"lace{side}{i}", (sx, 0.152, lz), (0.096, 0.020, 0.009),
                            white, bevel=0.003, subsurf=0)
                attach(lace, arm, bone)
        else:
            shorts = loft(f"shorts{side}", [
                (1.16, 0.140, 0.142, 0.0),
                (1.02, 0.138, 0.140, 0.0),
                (0.92, 0.136, 0.138, 0.0),
            ], lower, xoff=sx)
            attach(shorts, arm, bone)
            roll = torus(f"shortCuff{side}", (sx, 0, 0.905), 0.132, 0.014, lower)
            attach(roll, arm, bone)
            # 裸腿
            leg = loft(f"leg{side}", [
                (0.94, 0.112, 0.114, 0.0),
                (0.72, 0.098, 0.100, 0.0),
                (0.50, 0.084, 0.086, 0.0),
                (0.34, 0.066, 0.068, 0.0),
                (0.26, 0.060, 0.062, 0.0),
            ], skin, xoff=sx)
            attach(leg, arm, bone)
            # 白袜
            sock = loft(f"sock{side}", [
                (0.34, 0.073, 0.075, 0.0),
                (0.24, 0.075, 0.077, 0.0),
                (0.15, 0.074, 0.076, 0.0),
            ], white, xoff=sx)
            attach(sock, arm, bone)
            # 运动鞋：外底 / 中底 / 鞋面 / 包头 / 后跟 / 鞋舌 / 鞋带
            outsole = rbox(f"outsole{side}", (sx, 0.058, 0.011), (0.163, 0.328, 0.022),
                           dark, bevel=0.010, subsurf=1)
            attach(outsole, arm, bone)
            mid = rbox(f"midsole{side}", (sx, 0.058, 0.036), (0.160, 0.322, 0.034),
                       sole, bevel=0.014, subsurf=1)
            attach(mid, arm, bone)
            sneaker = rbox(f"sneaker{side}", (sx, 0.050, 0.104), (0.152, 0.312, 0.104),
                           shoe, bevel=0.042, subsurf=1)
            attach(sneaker, arm, bone)
            toe = rbox(f"toe{side}", (sx, 0.168, 0.086), (0.118, 0.072, 0.048),
                       white, bevel=0.016, subsurf=1)
            attach(toe, arm, bone)
            heel = rbox(f"heel{side}", (sx, -0.068, 0.100), (0.128, 0.066, 0.058),
                        white, bevel=0.016, subsurf=1)
            attach(heel, arm, bone)
            tongue = rbox(f"tongue{side}", (sx, 0.098, 0.152), (0.058, 0.030, 0.044),
                          white, bevel=0.010, subsurf=1)
            attach(tongue, arm, bone)
            for i, lz in enumerate((0.132, 0.148)):
                lace = rbox(f"lace{side}{i}", (sx, 0.128, lz), (0.082, 0.052, 0.008),
                            white, bevel=0.003, subsurf=0)
                attach(lace, arm, bone)

    build_head(a, arm, skin, hair, white, dark, blush, lip)
    build_accessories(a, arm, cloth, accent, skin, hair, shoe, white, dark, lower)
    build_hair(a, arm, hair)

    actions = build_actions(arm)
    print("RIG_READY", a.name, "role=", a.role, "bones=", len(BONES), "actions=", len(actions))
    return arm


def build_head(a, arm, skin, hair, white, dark, blush, lip):
    # 头壳：蛋形放样（下颌收窄 + 后脑饱满），比球体更接近参考脸型
    skull = loft("head", [
        (1.862, 0.072, 0.072, 0.020),
        (1.895, 0.110, 0.108, 0.016),
        (1.945, 0.155, 0.150, 0.010),
        (2.005, 0.195, 0.190, 0.006),
        (2.065, 0.212, 0.204, 0.002),
        (2.135, 0.216, 0.208, 0.0),
        (2.200, 0.208, 0.200, 0.0),
        (2.255, 0.180, 0.174, 0.0),
        (2.300, 0.112, 0.108, 0.0),
        (2.320, 0.044, 0.044, 0.0),
    ], skin, seg=34)
    attach(skull, arm, "head")
    for side, sx in (("L", -0.203), ("R", 0.203)):
        ear = sphere(f"ear{side}", (sx, 0.012, 2.035), 0.052, skin, zscale=1.12,
                     yscale=0.66, segments=16, rings=12)
        attach(ear, arm, "head")
        inner = sphere(f"earIn{side}", (sx, 0.020, 2.030), 0.030, blush,
                       zscale=0.95, yscale=0.5, segments=12, rings=8, xscale=0.7)
        attach(inner, arm, "head")
    # 眼：深棕虹膜 + 高光 + 薄上眼睑，避免“护目镜”观感
    for side, sx in (("L", -0.082), ("R", 0.082)):
        socket = sphere(f"eyeWhite{side}", (sx, 0.176, 2.070), 0.058, white,
                        zscale=1.0, yscale=0.55, segments=20, rings=14)
        iris = sphere(f"iris{side}", (sx, 0.196, 2.070), 0.048, dark,
                      zscale=1.0, yscale=0.5, segments=18, rings=12)
        glint = sphere(f"glint{side}", (sx - 0.016, 0.212, 2.086), 0.014, white,
                       segments=10, rings=8)
        attach(socket, arm, "head")
        attach(iris, arm, "head")
        attach(glint, arm, "head")
        brow = rbox(f"brow{side}", (sx, 0.184, 2.166), (0.090, 0.020, 0.018),
                    hair, bevel=0.006, subsurf=1)
        brow.rotation_euler.y = math.radians(-9 if side == "L" else 9)
        attach(brow, arm, "head")
    nose = sphere("nose", (0, 0.212, 2.008), 0.028, skin, zscale=0.85, segments=14, rings=10)
    attach(nose, arm, "head")
    mouth = rbox("mouth", (0, 0.190, 1.948), (0.070, 0.012, 0.014), lip, bevel=0.005, subsurf=1)
    attach(mouth, arm, "head")
    for side, sx in (("L", -0.135), ("R", 0.135)):
        cheek = sphere(f"cheek{side}", (sx, 0.155, 1.985), 0.042, blush,
                       zscale=0.55, yscale=0.35, segments=12, rings=8)
        attach(cheek, arm, "head")


def build_hair(a, arm, hair):
    """student 尖刺短发（发壳 + 锥形发束）；戴帽角色露刘海与鬓角。"""
    if a.role == "student":
        dome = loft("hairDome", [
            (2.10, 0.226, 0.200, -0.030),
            (2.18, 0.230, 0.205, -0.030),
            (2.25, 0.214, 0.192, -0.026),
            (2.31, 0.172, 0.156, -0.018),
            (2.355, 0.092, 0.086, -0.008),
            (2.38, 0.024, 0.024, 0.0),
        ], hair)
        attach(dome, arm, "head")
        # 分层发束：前额大束 → 中层 → 顶部碎发 → 后脑
        locks = [
            ((-0.10, 0.135, 2.16), (-0.10, 0.42, 0.90), 0.098, 0.26),
            ((0.02, 0.145, 2.17), (0.04, 0.36, 0.93), 0.104, 0.29),
            ((0.13, 0.125, 2.16), (0.16, 0.42, 0.89), 0.092, 0.24),
            ((-0.17, 0.075, 2.14), (-0.40, 0.34, 0.85), 0.076, 0.20),
            ((0.18, 0.070, 2.14), (0.42, 0.32, 0.85), 0.076, 0.20),
            ((-0.20, -0.020, 2.16), (-0.74, 0.05, 0.67), 0.068, 0.18),
            ((0.20, -0.020, 2.16), (0.74, 0.05, 0.67), 0.068, 0.18),
            ((-0.06, 0.040, 2.28), (-0.16, 0.20, 0.96), 0.062, 0.15),
            ((0.07, 0.030, 2.28), (0.18, 0.18, 0.96), 0.062, 0.15),
            ((0.00, -0.040, 2.29), (0.0, -0.12, 0.99), 0.058, 0.14),
            ((-0.11, -0.105, 2.20), (-0.30, -0.42, 0.86), 0.072, 0.19),
            ((0.11, -0.105, 2.20), (0.30, -0.42, 0.86), 0.072, 0.19),
            ((0.00, -0.135, 2.19), (0.0, -0.56, 0.83), 0.078, 0.21),
        ]
        for i, (base, d, r1, ln) in enumerate(locks):
            sp = cone(f"lock{i}", base, d, r1, ln, hair)
            attach(sp, arm, "head")
        # 鬓角
        for side, sx in (("L", -0.198), ("R", 0.198)):
            sb = sphere(f"sideburn{side}", (sx, 0.055, 2.03), 0.055, hair,
                        zscale=1.7, yscale=0.55, segments=12, rings=10)
            attach(sb, arm, "head")
    else:
        # 帽子下露出的刘海
        for i, (sx, tilt) in enumerate(((-0.13, 24), (-0.04, 10), (0.05, -6), (0.13, -22))):
            fr = cyl(f"fringe{i}", (sx, 0.172, 2.132), 0.044, 0.100, hair, verts=8,
                     rot=(math.radians(102), 0, math.radians(tilt)))
            fr.scale.z = 0.5
            attach(fr, arm, "head")
        for side, sx in (("L", -0.20), ("R", 0.20)):
            sb = sphere(f"sideburn{side}", (sx, 0.04, 2.02), 0.045, hair,
                        zscale=1.6, yscale=0.5, segments=12, rings=10)
            attach(sb, arm, "head")


def build_accessories(a, arm, cloth, accent, skin, hair, shoe, white, dark, lower):
    if a.role == "student":
        # 卫衣帽兜（脑后）
        hood = sphere("hood", (0, -0.155, 1.80), 0.155, cloth,
                      zscale=0.85, yscale=0.72, segments=20, rings=14)
        attach(hood, arm, "spine")
        # 抽绳
        for side, sx in (("L", -0.045), ("R", 0.045)):
            cord = cyl(f"cord{side}", (sx, 0.145, 1.70), 0.012, 0.16, white, verts=8)
            attach(cord, arm, "spine")
        # 袋鼠兜
        pocket = rbox("pocket", (0, 0.135, 1.28), (0.30, 0.05, 0.18), cloth,
                      bevel=0.02, subsurf=1)
        attach(pocket, arm, "spine")
        # 斜挎带 + 黄包
        strap = rbox("strap", (0.10, 0.190, 1.50), (0.026, 0.012, 0.46), dark,
                     bevel=0.005, subsurf=0)
        strap.rotation_euler.y = math.radians(19)
        attach(strap, arm, "spine")
        bag = rbox("bag", (-0.238, 0.145, 1.150), (0.175, 0.105, 0.215), accent,
                   bevel=0.04, subsurf=1)
        attach(bag, arm, "spine")
        flap = rbox("bagFlap", (-0.238, 0.196, 1.212), (0.166, 0.030, 0.118), accent,
                    bevel=0.022, subsurf=1)
        attach(flap, arm, "spine")

    elif a.role == "guide":
        # 白色宽檐遮阳帽
        brim = cyl("hatBrim", (0, 0, 2.165), 0.315, 0.028, white, yscale=1.05)
        attach(brim, arm, "head")
        crown = loft("hatCrown", [
            (2.165, 0.235, 0.225, 0.0),
            (2.23, 0.232, 0.222, 0.0),
            (2.31, 0.205, 0.196, 0.0),
            (2.37, 0.135, 0.130, 0.0),
            (2.41, 0.045, 0.045, 0.0),
        ], white)
        attach(crown, arm, "head")
        band = torus("hatBand", (0, 0, 2.20), 0.234, 0.018, accent, yscale=0.95)
        attach(band, arm, "head")
        # 白衬衫领
        collar = torus("collar", (0, 0.01, 1.815), 0.115, 0.028, white, yscale=0.9)
        attach(collar, arm, "spine")
        # 工牌挂绳 + 牌
        lanyard = rbox("lanyard", (0.075, 0.150, 1.62), (0.032, 0.016, 0.24), dark,
                       bevel=0.006, subsurf=0)
        attach(lanyard, arm, "spine")
        badge = rbox("badge", (0.075, 0.162, 1.425), (0.105, 0.020, 0.075), white,
                     bevel=0.014, subsurf=1)
        attach(badge, arm, "spine")
        # 深灰斜挎包（贴左胯）
        bag = rbox("bag", (-0.265, 0.09, 1.16), (0.145, 0.105, 0.19), dark,
                   bevel=0.035, subsurf=1)
        attach(bag, arm, "spine")
        bagstrap = rbox("bagStrap", (0.06, 0.150, 1.46), (0.042, 0.018, 0.52), dark,
                        bevel=0.006, subsurf=0)
        bagstrap.rotation_euler.y = math.radians(-17)
        attach(bagstrap, arm, "spine")

    elif a.role == "traveler":
        # 橙色棒球帽（帽冠贴头 + 前檐向外伸）
        cap = loft("cap", [
            (2.160, 0.234, 0.228, -0.012),
            (2.240, 0.232, 0.226, -0.012),
            (2.305, 0.204, 0.198, -0.008),
            (2.35, 0.132, 0.128, 0.0),
            (2.38, 0.048, 0.048, 0.0),
        ], cloth)
        attach(cap, arm, "head")
        visor = rbox("visor", (0, 0.268, 2.144), (0.198, 0.208, 0.038), cloth,
                     bevel=0.020, subsurf=1, rot=(math.radians(-16), 0, 0))
        attach(visor, arm, "head")
        visor_edge = rbox("visorEdge", (0, 0.268, 2.120), (0.188, 0.198, 0.012),
                          dark, bevel=0.005, subsurf=1, rot=(math.radians(-16), 0, 0))
        attach(visor_edge, arm, "head")
        cap_band = torus("capBand", (0, 0.0, 2.172), 0.210, 0.008, dark, yscale=0.96)
        attach(cap_band, arm, "head")
        # 护目镜挂脖（领口，不贴下巴）
        for side, sx in (("L", -0.072), ("R", 0.072)):
            lens = sphere(f"goggles{side}", (sx, 0.148, 1.775), 0.042, dark,
                          zscale=0.85, yscale=0.32, segments=16, rings=12)
            attach(lens, arm, "spine")
        gbridge = rbox("gogglesBridge", (0, 0.150, 1.775), (0.036, 0.017, 0.016), dark,
                       bevel=0.005, subsurf=0)
        attach(gbridge, arm, "spine")
        # 大背囊（比躯干更宽更高，正面能看到轮廓）
        pack = rbox("pack", (0, -0.285, 1.60), (0.560, 0.300, 0.720), dark,
                    bevel=0.09, subsurf=1)
        attach(pack, arm, "spine")
        lid = rbox("packLid", (0, -0.300, 1.955), (0.500, 0.280, 0.150), dark,
                   bevel=0.06, subsurf=1)
        attach(lid, arm, "spine")
        for side, sx in (("L", -0.165), ("R", 0.165)):
            pstrap = rbox(f"packStrap{side}", (sx, 0.135, 1.55), (0.058, 0.032, 0.42),
                          dark, bevel=0.012, subsurf=1)
            attach(pstrap, arm, "spine")
            pbuckle = rbox(f"buckle{side}", (sx, 0.152, 1.53), (0.050, 0.022, 0.045),
                           cloth, bevel=0.008, subsurf=0)
            attach(pbuckle, arm, "spine")
        # 侧挂水壶
        bottle = cyl("bottle", (-0.235, 0.10, 1.45), 0.05, 0.22, dark, yscale=0.85)
        attach(bottle, arm, "spine")
        # 腰带
        belt = torus("belt", (0, 0.004, 1.12), 0.246, 0.024, dark, yscale=0.62)
        attach(belt, arm, "spine")
        # 坐垫卷
        roll = cyl("bedroll", (0, -0.30, 1.24), 0.09, 0.30, cloth,
                   verts=16, rot=(0, math.radians(90), 0))
        attach(roll, arm, "spine")


def bake_modifiers():
    """把 BEVEL / SUBSURF 烘焙进网格（Armature 保留），否则蒙皮 GLB 导出会丢圆角。"""
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            if m.type in {"BEVEL", "SUBSURF"}:
                bpy.ops.object.modifier_apply(modifier=m.name)
    print("BAKED modifiers")


def join_body(name):
    """把所有分件合并为单一蒙皮网格：保留材质槽与顶点组，减少运行期 draw call。"""
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(meshes) < 2:
        return meshes[0] if meshes else None
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = f"{name}_body"
    print("JOINED meshes=", len(meshes), "-> 1")
    return obj


def main():
    a = parse_args()
    clear_scene()
    build(a)
    bake_modifiers()
    join_body(a.name)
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
