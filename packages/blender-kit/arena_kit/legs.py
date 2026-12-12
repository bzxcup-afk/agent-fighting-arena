"""腿部反解：侧视平面（x 向前、z 向上，骨架坐标，米）里给脚踝位置，求大腿 / 小腿 / 脚掌的 pitch。

骨长从当前骨架读，manifest 里改了 body.leg / height 也对。膝盖总往前弯；够不到时腿伸直指向目标。
普通踝锁只解侧视平面，腿和骨盆不要加 yaw / roll。前掌锁定使用三维反解，foot.yaw 控制脚尖朝向，toe.pitch 控制抬跟。
"""
import math

import bpy
from mathutils import Quaternion, Vector

from .pose import local_rotation, pose_from
from .skeleton import armature


def _leg(side):
    bones = armature().data.bones
    th, sh = bones['thigh_' + side], bones['shin_' + side]
    return th.head_local.z, th.length, sh.length


def solve(side, hip_x, hip_z, ax, az, tilt=0.0):
    """髋关节在 (hip_x, hip_z)、骨盆前倾 tilt 度时，让脚踝到 (ax, az) 的 (thigh, shin, foot) pitch（度）。"""
    _, a, b = _leg(side)
    dx, dz = ax - hip_x, hip_z - az
    r = max(.04, min(a + b, math.hypot(dx, dz)))
    knee = math.degrees(math.acos(max(-1.0, min(1.0, (r * r - a * a - b * b) / (2 * a * b)))))
    glob = math.degrees(math.atan2(dx, dz) + math.acos(max(-1.0, min(1.0, (a * a + r * r - b * b) / (2 * a * r)))))
    return glob + tilt, -knee, knee - glob


def _heel_value(heel, side):
    """读取一侧的前掌角度。

    ``heel`` 可以是一个同时作用于两脚的数字，也可以是按 L/R 分侧指定的字典。这个小解析器放在腿部模块里，方便 pose/make_action 复用而不
    需要理解姿势描述的其他部分。
    """
    if heel is None:
        return None
    if isinstance(heel, dict):
        value = heel.get(side)
        if value is None:
            return None
    else:
        value = heel
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ValueError('kit.legs：heel[%s] 必须是数字，收到 %r' % (side, value))
    value = float(value)
    if not -10.0 <= value <= 40.0:
        raise ValueError('kit.legs：heel[%s] 必须在 -10..40 度之间，收到 %r' % (side, value))
    return value


def _contact_offset(side, pitch):
    """脚踝到跖球的侧视偏移。toe.head 与旧 foot_tip 的原点重合。"""
    bones = armature().data.bones
    if 'toe_' + side not in bones:
        raise ValueError('抬跟求解需要 v2 骨架')
    d = bones['toe_' + side].head_local - bones['foot_' + side].head_local
    a = math.radians(pitch)
    c, s = math.cos(a), math.sin(a)
    return c * d.x - s * d.z, s * d.x + c * d.z


def legs(pose, r=None, l=None, heel=None):
    """在 ``pose`` 上解腿。

    ``r`` / ``l`` 是右 / 左目标点的 ``(前后, 离地高)``，默认仍表示脚踝
    位置，保持 v1 行为。传入 ``heel`` 后，目标点改为前掌接触点，并用给定
    的脚跟抬起角度反推脚踝位置。``heel`` 可为数字，或按侧 L/R 指定的字典。单位为米和度。
    heel 要求 v2，范围 −10..40°，超限或缺骨报 ValueError。接触点是 toe 骨头端。
    只给一条腿就只解那条。返回新姿势，``pose`` 不变。
    """
    pel = pose.get('pelvis') or {}
    x, _, z = pel.get('loc', (0.0, 0.0, 0.0))
    tilt = pel.get('pitch', 0.0)
    out = {}
    for side, tgt in (('R', r), ('L', l)):
        if tgt is None:
            continue
        if not isinstance(tgt, (tuple, list)) or len(tgt) != 2:
            raise ValueError('kit.legs：%s 要写成 (前后, 离地高)，收到 %r' % (side.lower(), tgt))
        heel_angle = _heel_value(heel, side)
        ax, az = float(tgt[0]), float(tgt[1])
        if heel_angle is not None:
            # foot 的最终局部角会比平脚解少 heel，因此接触偏移按相反角度
            # 估算。toe.head 是前掌枢轴，不使用 toe.tail。
            ox, oz = _contact_offset(side, -heel_angle)
            ax, az = ax - ox, az - oz
        hip_z, _, _ = _leg(side)
        th, sh, ft = solve(side, x, hip_z + z, ax, az, tilt)
        if heel_angle is not None:
            # solve() 返回的是平脚时的脚掌角。正 heel 表示脚跟抬起，
            # 因而脚掌局部角度向下补偿；toe 骨再向上折回，保持前掌接触。
            ft -= heel_angle
        out['thigh_' + side], out['shin_' + side], out['foot_' + side] = {'pitch': th}, {'pitch': sh}, {'pitch': ft}
        if heel_angle is not None and ('toe_' + side) in armature().data.bones:
            # 脚跟抬起时前掌局部骨向上折回，减少鞋面视觉上的折断。
            out['toe_' + side] = {'pitch': min(40.0, max(-10.0, heel_angle))}
    return pose_from(pose, **out)


def check_lock(lock, length):
    """校验 make_action 的 lock 参数；不合法时抛中文 ValueError。"""
    if not isinstance(lock, dict):
        raise ValueError('锁地 lock 要写成 {"L": (开始帧, 结束帧)}，收到 %r' % (lock,))
    for side, span in lock.items():
        if side in ('L_toe', 'R_toe'):
            if side[0] in lock or 'toe_' + side[0] not in armature().pose.bones:
                raise ValueError('前掌锁定需要 v2，同侧不能同时锁脚踝')
        if side not in ('L', 'R', 'L_toe', 'R_toe'):
            raise ValueError('锁地 lock 的键只能是 "L"、"R"、"L_toe" 或 "R_toe"，收到 %r' % (side,))
        if not isinstance(span, (tuple, list)) or len(span) != 2:
            raise ValueError('锁地 lock["%s"] 要写成 (开始帧, 结束帧)，收到 %r' % (side, span))
        f0, f1 = span
        if not (isinstance(f0, int) and isinstance(f1, int) and 1 <= f0 < f1 <= length):
            raise ValueError('锁地 lock["%s"] 要满足 1 ≤ 开始 < 结束 ≤ %d，收到 %r' % (side, length, span))


def _delta(pb):
    """姿势旋转转回骨架坐标轴，去掉骨骼自身的静止朝向。"""
    rest = pb.bone.matrix_local.to_quaternion()
    return rest @ pb.rotation_quaternion @ rest.inverted()


def _pivot_leg(obj, side, target, yaw, heel, frame):
    """固定跖球，绕竖轴转脚。膝盖向脚尖方向弯，抵消骨盆转动。"""
    bones = obj.pose.bones
    thigh, shin, foot, toe = (bones[n + side] for n in ('thigh_', 'shin_', 'foot_', 'toe_'))
    turn = Quaternion((0, 0, 1), yaw)
    sole = turn @ Quaternion((0, 1, 0), heel)
    ankle = target - sole @ (toe.bone.head_local - foot.bone.head_local)
    hip = thigh.head.copy()
    axis = ankle - hip
    a, b = thigh.bone.length, shin.bone.length
    dist = max(abs(a - b) + 1e-6, min(a + b, axis.length))
    axis.normalize()
    pole = turn @ Vector((1, 0, 0))
    across = axis.cross(pole)
    if across.length < 1e-6:
        raise ValueError('前掌锁定时膝盖方向不明确，请调整支撑腿姿势')
    bend = across.normalized().cross(axis)
    along = (a*a + dist*dist - b*b) / (2*dist)
    knee = axis * along + bend * math.sqrt(max(0, a*a - along*along))
    parent = _delta(bones['pelvis'])
    down = Vector((0, 0, -1))
    for pb, world in ((thigh, down.rotation_difference(knee) @ turn),
                      (shin, down.rotation_difference(axis * dist - knee) @ turn),
                      (foot, sole)):
        rest = pb.bone.matrix_local.to_quaternion()
        pb.rotation_quaternion = rest.inverted() @ parent.inverted() @ world @ rest
        pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
        parent = world


def lock_span(obj, side, f0, f1):
    """踝锁沿用侧视平面求解。前掌锁定保留抬跟和转脚，允许转髋。"""
    scene = bpy.context.scene
    keep = scene.frame_current
    toe = side.endswith('_toe')
    side = side[0]
    anchor = ('toe_' if toe else 'foot_') + side
    try:
        scene.frame_set(f0)
        t = obj.pose.bones[anchor].head.copy()
        if toe:
            # 先采样整段，防止新插入的关键帧改变下一帧的输入。
            angles = {}
            for f in range(f0, f1 + 1):
                scene.frame_set(f)
                yaw = _delta(obj.pose.bones['foot_' + side]).to_euler('XYZ').z
                heel = -_delta(obj.pose.bones[anchor]).to_euler('XYZ').y
                angles[f] = yaw, heel
            for f, (yaw, heel) in angles.items():
                scene.frame_set(f)
                _pivot_leg(obj, side, t, yaw, heel, f)
            return
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            pel = obj.pose.bones['pelvis']
            v = pel.tail - pel.head
            tilt = math.degrees(math.atan2(v.x, v.z))
            hip = obj.pose.bones['thigh_' + side].head
            for n, pitch in zip(('thigh_', 'shin_', 'foot_'), solve(side, hip.x, hip.z, t.x, t.z, tilt)):
                pb = obj.pose.bones[n + side]
                pb.rotation_quaternion = local_rotation(pb.bone, pitch)
                pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)
    finally:
        scene.frame_set(keep)
