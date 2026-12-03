import math
import re

import bpy
from mathutils import Quaternion, Vector

from .skeleton import armature

FORWARD = Vector((1.0, 0.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
POSE_KEYS = ('pitch', 'yaw', 'roll', 'loc')


def _pitch_axis(bone):
    """让"正 pitch = 末端向前摆"的转轴；水平骨骼退化时取 -Y（正值末端上抬）。"""
    d = (bone.tail_local - bone.head_local).normalized()
    axis = d.cross(FORWARD)
    return axis.normalized() if axis.length > 1e-6 else Vector((0.0, -1.0, 0.0))


def local_rotation(bone, pitch=0.0, yaw=0.0, roll=0.0):
    """把骨架轴向的语义角度换成 pose bone 的局部四元数（相对父骨骼）。"""
    d = (bone.tail_local - bone.head_local).normalized()
    r = (Quaternion(UP, math.radians(yaw))
         @ Quaternion(_pitch_axis(bone), math.radians(pitch))
         @ Quaternion(d, math.radians(roll)))
    rest = bone.matrix_local.to_quaternion()
    return rest.inverted() @ r @ rest


def _bone_value(name, v):
    if v is None or isinstance(v, dict):
        return v
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return {'pitch': float(v)}
    raise ValueError('骨骼 %s 的值要是 dict、数字（pitch）或 None（回到静止），收到 %r' % (name, v))


def pose_from(base, **bones):
    """在 base 上局部改动，返回新姿势（base 不变）。每根骨骼：dict 只覆盖写到的键，其余沿用 base；
    数字是 pitch 的简写；None 表示这根骨骼回到静止姿态。例：kit.pose_from(STANCE, upperArm_R=90, foreArm_R={'roll': 20})"""
    out = {k: dict(v) for k, v in base.items()}
    for name, v in bones.items():
        v = _bone_value(name, v)
        if v is None:
            out.pop(name, None)
        else:
            out.setdefault(name, {}).update(v)
    return out


class _Prev(dict):
    """make_action 里的"沿用上一键"标记。"""


def prev(**bones):
    """只用在 make_action 的关键帧里，代替整套姿势：沿用上一个关键帧的姿势，只改写到的骨骼（规则同 pose_from）。
    例：(14, kit.prev(chest={'yaw': 12}))"""
    for name, v in bones.items():
        _bone_value(name, v)
    return _Prev(bones)


_SIDE = re.compile(r'_(L|R)(?=_|$)')


def mirror_pose(p):
    """左右镜像：骨骼名的 _L / _R 互换，yaw、roll 取反，骨盆 loc 的 y 取反，pitch 不变。"""
    out = {}
    for name, spec in p.items():
        m = {}
        for k, v in spec.items():
            if k in ('yaw', 'roll'):
                m[k] = -v
            elif k == 'loc':
                m[k] = (v[0], -v[1], v[2])
            else:
                m[k] = v
        out[_SIDE.sub(lambda g: '_' + ('R' if g.group(1) == 'L' else 'L'), name)] = m
    return out


def apply_pose(obj, pose):
    """设置整套姿势；pose 里没提到的骨骼回到静止姿态。"""
    for name, spec in pose.items():
        if name not in obj.pose.bones:
            raise ValueError('未知骨骼 %s' % name)
        bad = [k for k in spec if k not in POSE_KEYS]
        if bad:
            raise ValueError('骨骼 %s 的未知参数 %s，可用：%s' % (name, bad, POSE_KEYS))
        if 'loc' in spec and name != 'pelvis':
            raise ValueError('骨长锁定：只有 pelvis 可以用 loc，%s 只能转动' % name)
    for pb in obj.pose.bones:
        spec = pose.get(pb.name, {})
        bone = obj.data.bones[pb.name]
        pb.rotation_quaternion = local_rotation(bone, spec.get('pitch', 0.0), spec.get('yaw', 0.0), spec.get('roll', 0.0))
        pb.location = bone.matrix_local.to_quaternion().inverted() @ Vector(spec.get('loc', (0.0, 0.0, 0.0)))


def make_action(name, length, keys, active=None, spawn=None):
    """创建动作：帧 1..length（60 fps），每个关键帧给出整套姿势。"""
    if bpy.data.actions.get(name) is not None:
        raise ValueError('动作 %s 已存在' % name)
    if length < 2:
        raise ValueError('动作至少 2 帧')
    for frame, _ in keys:
        if not 1 <= frame <= length:
            raise ValueError('关键帧 %d 超出 1..%d' % (frame, length))
    if active is not None:
        a0, a1 = active
        if not 1 < a0 <= a1 <= length:
            raise ValueError('active 必须满足 1 < 开始 ≤ 结束 ≤ %d' % length)
    if spawn is not None and not 1 <= spawn <= length:
        raise ValueError('spawn 必须在 1..%d' % length)
    obj = armature()
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    act.use_frame_range = True
    act.frame_start = 1
    act.frame_end = length
    obj.animation_data.use_nla = False
    obj.animation_data.action = act
    resolved, last = [], None
    for frame, pose in sorted(keys, key=lambda k: k[0]):
        if isinstance(pose, _Prev):
            if last is None:
                raise ValueError('第一个关键帧（第 %d 帧）不能用 kit.prev：前面没有姿势可以沿用' % frame)
            pose = pose_from(last, **pose)
        resolved.append((frame, pose))
        last = pose
    for frame, pose in resolved:
        apply_pose(obj, pose)
        for pb in obj.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
            pb.keyframe_insert('location', frame=frame, group=pb.name)
    if active is not None:
        act.pose_markers.new('active_start').frame = active[0]
        act.pose_markers.new('active_end').frame = active[1]
    if spawn is not None:
        act.pose_markers.new('spawn').frame = spawn
    track = obj.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, act)
    obj.animation_data.action = None
    obj.animation_data.use_nla = False
    apply_pose(obj, {})
    return act
