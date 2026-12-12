import math
import re

import bpy
from mathutils import Quaternion, Vector

from .skeleton import armature

FORWARD = Vector((1.0, 0.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
POSE_KEYS = ('pitch', 'yaw', 'roll', 'loc')


_A_CHAIN = re.compile(r'^(upperArm|foreArm|hand|weapon)_([LR])(_tip)?$')
DOWN = Vector((0.0, 0.0, -1.0))


def _pitch_axis(d):
    """让"正 pitch = 末端向前摆"的转轴；水平骨骼退化时取 -Y（正值末端上抬）。d 是骨骼方向（单位向量）。"""
    axis = d.cross(FORWARD)
    return axis.normalized() if axis.length > 1e-6 else Vector((0.0, -1.0, 0.0))


def _compensation(bone):
    """A-Pose 骨架手臂链的补偿旋转 C：把同侧上臂的静止方向转回竖直向下。其他骨骼、垂手骨架返回 None。"""
    if bone.id_data.get('arena_rest_pose') != 'a-pose':
        return None
    m = _A_CHAIN.match(bone.name)
    if not m:
        return None
    upper = bone.id_data.bones['upperArm_' + m.group(2)]
    return (upper.tail_local - upper.head_local).normalized().rotation_difference(DOWN)


def local_rotation(bone, pitch=0.0, yaw=0.0, roll=0.0):
    """把骨架轴向的语义角度换成 pose bone 的局部四元数（相对父骨骼）。
    A-Pose 骨架的手臂链先乘补偿 C（上臂 r·C，其余 C⁻¹·r·C），角度语义与垂手骨架相同。"""
    d = (bone.tail_local - bone.head_local).normalized()
    c = _compensation(bone)
    if c is not None:
        d = c @ d
    r = (Quaternion(UP, math.radians(yaw))
         @ Quaternion(_pitch_axis(d), math.radians(pitch))
         @ Quaternion(d, math.radians(roll)))
    if c is not None:
        r = r @ c if bone.name.startswith('upperArm_') else c.inverted() @ r @ c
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


EASES = {
    'linear': ('LINEAR', None),
    'constant': ('CONSTANT', None),
    'ease_in': ('CUBIC', 'EASE_IN'),
    'ease_out': ('CUBIC', 'EASE_OUT'),
    'snap': ('EXPO', 'EASE_OUT'),
}


def _fcurves(act):
    """Blender 4.5 的动作曲线（兼容分层动作 API）。"""
    try:
        return list(act.fcurves)
    except AttributeError:
        from bpy_extras import anim_utils
        return list(anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves)


def make_action(name, length, keys, active=None, spawn=None, lock=None):
    """创建动作：帧 1..length（60 fps）。keys 是 (帧, 姿势) 或 (帧, 姿势, 缓动)；姿势可用 kit.prev(...) 沿用上一键；缓动作用于本键到下一键：linear / constant / ease_in / ease_out / snap，不写 = Bezier。lock={'L': (开始, 结束)} 让这只脚在该帧段锁地（逐帧重解腿，脚掌放平）。"""
    if bpy.data.actions.get(name) is not None:
        raise ValueError('动作 %s 已存在' % name)
    if length < 2:
        raise ValueError('动作至少 2 帧')
    parsed = []
    for k in keys:
        if len(k) not in (2, 3):
            raise ValueError('关键帧写成 (帧, 姿势) 或 (帧, 姿势, 缓动)，收到 %d 项' % len(k))
        frame, pose, ease = k[0], k[1], (k[2] if len(k) == 3 else None)
        if not 1 <= frame <= length:
            raise ValueError('关键帧 %d 超出 1..%d' % (frame, length))
        if ease is not None and (not isinstance(ease, str) or ease not in EASES):
            raise ValueError('未知缓动 %r，可用：%s' % (ease, ', '.join(EASES)))
        parsed.append((frame, pose, ease))
    resolved, last = [], None
    for frame, pose, ease in sorted(parsed, key=lambda k: k[0]):
        if isinstance(pose, _Prev):
            if last is None:
                raise ValueError('动作 %s：第一个关键帧（第 %d 帧）不能用 kit.prev：前面没有姿势可以沿用' % (name, frame))
            pose = pose_from(last, **pose)
        resolved.append((frame, pose, ease))
        last = pose
    if active is not None:
        a0, a1 = active
        if not 1 < a0 <= a1 <= length:
            raise ValueError('active 必须满足 1 < 开始 ≤ 结束 ≤ %d' % length)
    if spawn is not None and not 1 <= spawn <= length:
        raise ValueError('spawn 必须在 1..%d' % length)
    if lock is not None:
        from .legs import check_lock
        check_lock(lock, length)
    obj = armature()
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    act.use_frame_range = True
    act.frame_start = 1
    act.frame_end = length
    act['arena_keys'] = len(resolved)
    obj.animation_data.use_nla = False
    obj.animation_data.action = act
    for frame, pose, _ in resolved:
        apply_pose(obj, pose)
        for pb in obj.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
            if not pb.name.startswith('decor_'):
                pb.keyframe_insert('location', frame=frame, group=pb.name)
    eases = {frame: ease for frame, _, ease in resolved if ease}
    if eases:
        for fc in _fcurves(act):
            for kp in fc.keyframe_points:
                ease = eases.get(int(round(kp.co.x)))
                if ease:
                    kp.interpolation, easing = EASES[ease]
                    if easing:
                        kp.easing = easing
    if lock:  # 缓动先设好：锁地要按最终的骨盆曲线逐帧解
        from .legs import lock_span
        for side in sorted(lock):
            f0, f1 = lock[side]
            lock_span(obj, side, f0, f1)
            act.pose_markers.new('lock_%s_start' % side).frame = f0
            act.pose_markers.new('lock_%s_end' % side).frame = f1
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
