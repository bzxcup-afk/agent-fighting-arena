# packages/blender-kit/arena_kit/body.py
"""按体型缩放标准骨架（毫米整数）。必须与 packages/bake/src/body-skeleton.ts 逐项一致。"""
import json
import os
import re

from .skeleton_data import get_skeleton

STANDARD = {'height': 1000, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': False}
ARM = re.compile(r'^(upperArm|foreArm|hand)_[LR](_tip)?$')
WEAPON = re.compile(r'^weapon_[LR](_tip)?$')
LEG = re.compile(r'^(thigh|shin)_[LR]$')
FOOT = re.compile(r'^(foot|toe)_[LR](_tip)?$')
ANKLE = 100
LEG_LEN = 850
REST_POSES = ('arms-down', 'a-pose')
PROFILES = ('standard', 'showcase')
# A-Pose：手臂链绕同侧肩点在 Y-Z 平面外展 40°。必须与 packages/bake/src/body-skeleton.ts 的 A_POSE 一致
A_POSE_SIN, A_POSE_COS = 643, 766
A_CHAIN = re.compile(r'^(upperArm|foreArm|hand|weapon)_[LR](_tip)?$')


def tdiv(a, b):
    """向零截断的整除（Python 的 // 向下取整，负数时与 TS 的 Math.trunc 不同）。"""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def _mm(v):
    return [int(round(x * 1000)) for x in v]


def scale_skeleton(body, rest_pose='arms-down', skeleton=None):
    """按体型缩放骨架，默认使用当前环境选择的骨架（未设置时为 v1）。

    ``skeleton`` 可传 ``'v1'``、``'v2'`` 或已加载的骨架字典。传入字典
    用于离线黄金样本，且不会改变全局默认版本。
    """
    if rest_pose not in REST_POSES:
        raise ValueError('restPose 只能是 %s，收到 %r' % ('、'.join(REST_POSES), rest_pose))
    table = get_skeleton(skeleton) if not isinstance(skeleton, dict) else skeleton
    bones = [b for b in table['bones'] if not b.get('group') or body[b['group']]]
    src = {b['name']: (_mm(b['head']), _mm(b['tail'])) for b in bones}

    def side(n):
        return 'L' if '_L' in n else 'R'

    if rest_pose == 'a-pose':
        def abduct(n, p):
            s = src['upperArm_' + side(n)][0]
            g = 1 if side(n) == 'L' else -1
            dy, dz = p[1] - s[1], p[2] - s[2]
            return [p[0], s[1] + tdiv(dy * A_POSE_COS - g * dz * A_POSE_SIN, 1000), s[2] + tdiv(g * dy * A_POSE_SIN + dz * A_POSE_COS, 1000)]
        for n in list(src):
            if A_CHAIN.match(n):
                h, t = src[n]
                src[n] = (abduct(n, h), abduct(n, t))

    def arm_pt(n, p):
        s = src['upperArm_' + side(n)][0]
        return [s[i] + tdiv((p[i] - s[i]) * body['arm'], 1000) for i in range(3)]

    def hand_shift(n):
        h = src['hand_' + side(n)][0]
        h2 = arm_pt(n, h)
        return [h2[i] - h[i] for i in range(3)]

    lift = tdiv(LEG_LEN * (body['leg'] - 1000), 1000)

    def tf(n, p):
        q = list(p)
        if ARM.match(n):
            q = arm_pt(n, q)
        elif WEAPON.match(n):
            d = hand_shift(n)
            q = [q[i] + d[i] for i in range(3)]
        if LEG.match(n):
            q = [q[0], q[1], ANKLE + tdiv((q[2] - ANKLE) * body['leg'], 1000)]
        elif not FOOT.match(n):
            q = [q[0], q[1], q[2] + lift]
        return [tdiv(x * body['height'], 1000) for x in q]

    return [{'name': b['name'], 'parent': b['parent'], 'head': tf(b['name'], src[b['name']][0]), 'tail': tf(b['name'], src[b['name']][1])} for b in bones]


def body_from_dir(fighter_dir):
    path = os.path.join(fighter_dir, 'manifest.json')
    if not os.path.exists(path):
        return dict(STANDARD)
    with open(path, encoding='utf-8') as fh:
        raw = (json.load(fh) or {}).get('body') or {}
    k = lambda key: int(round(raw[key] * 1000)) if key in raw else 1000
    return {'height': k('height'), 'arm': k('arm'), 'leg': k('leg'), 'wings': bool(raw.get('wings', False)), 'tail': bool(raw.get('tail', False))}


def rig_from_dir(fighter_dir):
    """manifest.json 的视觉档位与静止姿态（缺省 standard / arms-down），返回 new_fighter 的关键字参数。"""
    path = os.path.join(fighter_dir, 'manifest.json')
    raw = {}
    if os.path.exists(path):
        with open(path, encoding='utf-8') as fh:
            raw = json.load(fh) or {}
    return {'rest_pose': raw.get('restPose', 'arms-down'), 'profile': raw.get('visualProfile', 'standard')}
