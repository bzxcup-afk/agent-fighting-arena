"""腿部反解：侧视平面（x 向前、z 向上，骨架坐标，米）里给脚踝位置，求大腿 / 小腿 / 脚掌的 pitch。

骨长从当前骨架读，manifest 里改了 body.leg / height 也对。膝盖总往前弯；够不到时腿伸直指向目标。
脚掌保持静止朝向（平贴地面）。只解侧视平面：锁地段内不要给这条腿写 yaw / roll，骨盆也不要 yaw。
"""
import math

import bpy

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


def legs(pose, r=None, l=None):
    """在 pose 上解腿：r / l 是右 / 左脚踝的 (前后, 离地高)（米；前后相对骨盆静止位置，站立时离地高 0.10）。
    骨盆移动、下沉、前倾时脚留在给定位置。只给一条腿就只解那条。返回新姿势，pose 不变。"""
    pel = pose.get('pelvis') or {}
    x, _, z = pel.get('loc', (0.0, 0.0, 0.0))
    tilt = pel.get('pitch', 0.0)
    out = {}
    for side, tgt in (('R', r), ('L', l)):
        if tgt is None:
            continue
        if not isinstance(tgt, (tuple, list)) or len(tgt) != 2:
            raise ValueError('kit.legs：%s 要写成 (前后, 离地高)，收到 %r' % (side.lower(), tgt))
        hip_z, _, _ = _leg(side)
        th, sh, ft = solve(side, x, hip_z + z, tgt[0], tgt[1], tilt)
        out['thigh_' + side], out['shin_' + side], out['foot_' + side] = {'pitch': th}, {'pitch': sh}, {'pitch': ft}
    return pose_from(pose, **out)


def check_lock(lock, length):
    """校验 make_action 的 lock 参数；不合法时抛中文 ValueError。"""
    if not isinstance(lock, dict):
        raise ValueError('锁地 lock 要写成 {"L": (开始帧, 结束帧)}，收到 %r' % (lock,))
    for side, span in lock.items():
        if side not in ('L', 'R'):
            raise ValueError('锁地 lock 的键只能是 "L" 或 "R"，收到 %r' % (side,))
        if not isinstance(span, (tuple, list)) or len(span) != 2:
            raise ValueError('锁地 lock["%s"] 要写成 (开始帧, 结束帧)，收到 %r' % (side, span))
        f0, f1 = span
        if not (isinstance(f0, int) and isinstance(f1, int) and 1 <= f0 < f1 <= length):
            raise ValueError('锁地 lock["%s"] 要满足 1 ≤ 开始 < 结束 ≤ %d，收到 %r' % (side, length, span))


def lock_span(obj, side, f0, f1):
    """f0..f1 帧逐帧重解这条腿：脚踝停在第 f0 帧的位置，脚掌放平。调用时动作已挂在 obj 上。"""
    scene = bpy.context.scene
    keep = scene.frame_current
    scene.frame_set(f0)
    t = obj.pose.bones['foot_' + side].head.copy()
    names = ('thigh_', 'shin_', 'foot_')
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        pel = obj.pose.bones['pelvis']
        v = pel.tail - pel.head
        tilt = math.degrees(math.atan2(v.x, v.z))
        hip = obj.pose.bones['thigh_' + side].head
        for n, pitch in zip(names, solve(side, hip.x, hip.z, t.x, t.z, tilt)):
            pb = obj.pose.bones[n + side]
            pb.rotation_quaternion = local_rotation(obj.data.bones[n + side], pitch)
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)
    scene.frame_set(keep)
