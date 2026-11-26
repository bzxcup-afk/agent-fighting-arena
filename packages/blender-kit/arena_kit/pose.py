import math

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
    for frame, pose in sorted(keys, key=lambda k: k[0]):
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
