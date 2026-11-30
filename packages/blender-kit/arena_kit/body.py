# packages/blender-kit/arena_kit/body.py
"""按体型缩放标准骨架（毫米整数）。必须与 packages/bake/src/body-skeleton.ts 逐项一致。"""
import json
import os
import re

from .skeleton_data import SKELETON

STANDARD = {'height': 1000, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': False}
ARM = re.compile(r'^(upperArm|foreArm|hand)_[LR](_tip)?$')
WEAPON = re.compile(r'^weapon_[LR](_tip)?$')
LEG = re.compile(r'^(thigh|shin)_[LR]$')
FOOT = re.compile(r'^foot_[LR](_tip)?$')
ANKLE = 100
LEG_LEN = 850


def tdiv(a, b):
    """向零截断的整除（Python 的 // 向下取整，负数时与 TS 的 Math.trunc 不同）。"""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def _mm(v):
    return [int(round(x * 1000)) for x in v]


def scale_skeleton(body):
    bones = [b for b in SKELETON['bones'] if not b.get('group') or body[b['group']]]
    src = {b['name']: (_mm(b['head']), _mm(b['tail'])) for b in bones}

    def side(n):
        return 'L' if '_L' in n else 'R'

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
