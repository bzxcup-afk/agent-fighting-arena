"""不参与判定的头发、裙摆和飘带骨链，仅在 showcase 档生成。"""
import math
import re

import bpy
from mathutils import Vector

from .skeleton import armature
from .skeleton_data import SKELETON
from .state import STATE

DECOR_PREFIX = 'decor_'
# 与 visual.ts 的 SHOWCASE_LIMITS.maxDecorBones 一致。
MAX_DECOR_BONES = 96
# 与网页 anim-map.ts 的循环播放动作对应。
LOOPING = ('idle', 'walk_f', 'walk_b')
_NAME = re.compile(r'[a-z0-9]+(?:_[a-z0-9]+)*')
_ANCHORS = {bone['name'] for bone in SKELETON['bones'] if bone['deform']}


def decor_bones(obj=None):
    """返回骨架内的装饰骨名，按骨架顺序排列。"""
    obj = obj or armature()
    return [bone.name for bone in obj.data.bones if bone.name.startswith(DECOR_PREFIX)]


def add_decor_chain(name, parent, points, stiffness=120.0, damping=12.0, gravity=0.0):
    """用 n+1 个骨架坐标（米）创建 n 节连续装饰骨，返回新骨名。

    stiffness、damping、gravity 供摆动烘焙使用，单位为 1/s²、1/s、m/s²。
    """
    if STATE.get('profile') != 'showcase':
        raise ValueError('装饰骨只在 manifest.json 的 visualProfile 为 showcase 时可用')
    if not isinstance(name, str) or not _NAME.fullmatch(name):
        raise ValueError('装饰骨链名只能用小写字母、数字和单个下划线，收到 %r' % (name,))
    obj = armature()
    if parent not in _ANCHORS or parent not in obj.data.bones:
        raise ValueError('装饰骨链要挂在本角色的标准变形骨上（如 head、chest、pelvis、thigh_L），收到 %r' % (parent,))
    pts = [Vector(point) for point in points]
    if len(pts) < 2:
        raise ValueError('装饰骨链 %s 至少要 2 个点（1 节）' % name)
    if any(len(point) != 3 or not all(map(math.isfinite, point)) for point in pts):
        raise ValueError('装饰骨链 %s 的点必须是有限的三维坐标' % name)
    if any((b - a).length < 1e-3 for a, b in zip(pts, pts[1:])):
        raise ValueError('装饰骨链 %s 有长度小于 1 mm 的节' % name)
    names = ['%s%s_%d' % (DECOR_PREFIX, name, i + 1) for i in range(len(pts) - 1)]
    if len(names[-1]) > 63:
        raise ValueError('装饰骨名 %s 超过 Blender 的 63 字符上限' % names[-1])
    if any(n in obj.data.bones for n in names):
        raise ValueError('装饰骨链 %s 已存在' % name)
    total = len(decor_bones(obj)) + len(names)
    if total > MAX_DECOR_BONES:
        raise ValueError('装饰骨合计会有 %d 根，上限 %d 根' % (total, MAX_DECOR_BONES))
    stiffness, damping, gravity = map(float, (stiffness, damping, gravity))
    if stiffness < 0 or damping < 0 or not all(map(math.isfinite, (stiffness, damping, gravity))):
        raise ValueError('装饰骨链 %s 的弹簧参数必须有限，且刚度和阻尼不得为负' % name)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    try:
        bones = obj.data.edit_bones
        previous = bones[parent]
        for n, a, b in zip(names, pts, pts[1:]):
            bone = bones.new(n)
            bone.head, bone.tail, bone.roll, bone.use_deform = a, b, 0.0, True
            bone.parent = previous
            bone.use_connect = previous.name != parent
            previous = bone
    finally:
        bpy.ops.object.mode_set(mode='OBJECT')
    for n in names:
        pose_bone = obj.pose.bones[n]
        pose_bone.rotation_mode = 'QUATERNION'
        pose_bone['arena_stiffness'] = stiffness
        pose_bone['arena_damping'] = damping
        pose_bone['arena_gravity'] = gravity
    return names
