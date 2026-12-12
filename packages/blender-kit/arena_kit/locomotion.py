"""P1-B 的基础移动姿势。

在 new_fighter 后生成姿势字典或 make_action 关键帧，腿长取自当前骨架。作者可以在返回值上继续用 ``pose_from`` 做局部修改。角度
沿用 ``pose.local_rotation`` 的语义，前脚掌角度限制为 -10..40 度。
"""

import math

from .pose import pose_from, mirror_pose, _pelvis_loc, _number as _angle
from .legs import legs, _contact_offset, _leg
from .skeleton import BONE_NAMES
from .state import STATE
from .body import tdiv


_GUARDS = {'high', 'medium', 'low'}
_SIDES = ('L', 'R')


def _number(pose, bone):
    return _angle(pose, bone, 'pitch')


def stance_profile(width=0.32, crouch=0.05, lean=6, guard='high', lead='L',
                   bounce=0.015, tempo=1.0, base=None):
    """创建可派生待机、走路和防御的站姿描述。

    ``width``、``crouch``、``bounce`` 是米，``lean`` 是角度，``tempo`` 是
    正的速度倍率。width 为站距 0.05..0.8，crouch 为下沉 0..0.5，bounce 为起伏 0..0.15。
    lean 为前倾 −45..45°，guard 为 high/medium/low，lead 为 L/R，base 为可选基础姿势。越界报 ValueError。描述是普通字典，方便写入角色
    的构建脚本或直接传给下面的辅助函数。
    """
    if not isinstance(width, (int, float)) or not 0.05 <= width <= 0.8:
        raise ValueError('stance_profile 的 width 必须在 0.05..0.8 m 之间')
    if not isinstance(crouch, (int, float)) or not 0.0 <= crouch <= 0.5:
        raise ValueError('stance_profile 的 crouch 必须在 0..0.5 m 之间')
    if not isinstance(lean, (int, float)) or not -45.0 <= lean <= 45.0:
        raise ValueError('stance_profile 的 lean 必须在 -45..45 度之间')
    if guard not in _GUARDS:
        raise ValueError('stance_profile 的 guard 只能是 high、medium 或 low')
    if lead not in _SIDES:
        raise ValueError("stance_profile 的 lead 只能是 'L' 或 'R'")
    if not isinstance(bounce, (int, float)) or not 0.0 <= bounce <= 0.15:
        raise ValueError('stance_profile 的 bounce 必须在 0..0.15 m 之间')
    if not isinstance(tempo, (int, float)) or tempo <= 0:
        raise ValueError('stance_profile 的 tempo 必须大于 0')
    return {
        'base': pose_from(base) if base is not None else None,
        'width': float(width),
        'crouch': float(crouch),
        'lean': float(lean),
        'guard': guard,
        'lead': lead,
        'bounce': float(bounce),
        'tempo': float(tempo),
    }


def _profile_pose(style, crouch=None):
    """从 profile 得到一份基础姿势。导入 defaults 放在函数内以避免循环。"""
    from .defaults import STANCE

    # 只在无自定义起势时填入默认护手，左右镜像后再按实际站距解腿。
    if style.get('base') is None:
        lead, rear = {'high': ((52, 100), (38, 122)), 'medium': ((43, 73), (25, 107)),
                      'low': ((29, 40), (6, 78))}[style['guard']]
        p = pose_from(STANCE, upperArm_L=lead[0], foreArm_L=lead[1],
                      upperArm_R=rear[0], foreArm_R=rear[1])
    else:
        p = pose_from(style['base'])
    if style['lead'] == 'R':
        p = mirror_pose(p)
    for side in _SIDES:
        p = pose_from(p, **{'thigh_' + side: None, 'shin_' + side: None, 'foot_' + side: None})
    x, y, _ = _pelvis_loc(p)
    z = -(style['crouch'] if crouch is None else crouch)
    return pose_from(p, pelvis={'loc': (x, y, z), 'pitch': style['lean']})


def _plant(style, pose):
    half = style['width'] * (.5 if style['lead'] == 'L' else -.5)
    height = STATE['body']['height'] / 10000
    return legs(pose, l=(half, height), r=(-half, height))


def takeoff_crouch(base, depth=0.08):
    """从 base 姿势返回新姿势，depth 为下沉米数 0..0.5。起跳前下沉骨盆并把膝盖推向前方，双脚保持可锁地姿势。"""
    if not isinstance(depth, (int, float)) or not 0.0 <= depth <= 0.5:
        raise ValueError('takeoff_crouch 的 depth 必须在 0..0.5 m 之间')
    x, y, z = _pelvis_loc(base)
    p = pose_from(base, pelvis={'loc': (x, y, z - float(depth))})
    for side in _SIDES:
        p = pose_from(
            p,
            **{
                'thigh_' + side: {'pitch': _number(p, 'thigh_' + side) + 18.0},
                'shin_' + side: {'pitch': _number(p, 'shin_' + side) - 24.0},
            }
        )
    return p


def toe_push(base, side, heel=25):
    """输入 base 姿势、side（L/R）和 heel（−10..40°），返回新姿势。生成一侧脚跟抬起、前掌压地的蹬地姿势。

    ``heel`` 从 foot 骨的 pitch 中扣除，toe 局部骨向上折回以抵消脚掌下压。v1 原样返回。
    """
    if side not in _SIDES:
        raise ValueError("toe_push 的 side 只能是 'L' 或 'R'")
    if not isinstance(heel, (int, float)) or isinstance(heel, bool) or not -10 <= heel <= 40:
        raise ValueError('toe_push 的 heel 必须在 -10..40 度之间')
    if 'toe_' + side not in BONE_NAMES:
        return pose_from(base)
    # 从原姿势正解跖球，再以同一接触点抬跟，避免首帧穿地。
    hip, a, b = _leg(side)
    x, _, z = _pelvis_loc(base)
    thigh = _number(base, 'thigh_' + side) - _number(base, 'pelvis')
    shin = thigh + _number(base, 'shin_' + side)
    dx, dz = _contact_offset(side, shin + _number(base, 'foot_' + side))
    th, sh = math.radians(thigh), math.radians(shin)
    point = (x + a * math.sin(th) + b * math.sin(sh) + dx,
             hip + z - a * math.cos(th) - b * math.cos(sh) + dz)
    return legs(base, heel=heel, **{side.lower(): point})


def air_tuck(base, amount=0.6):
    """从 base 姿势返回新姿势，amount 为 0..1。按比例把两腿从当前伸展姿势收向抱膝姿势。"""
    if not isinstance(amount, (int, float)) or isinstance(amount, bool) or not 0.0 <= amount <= 1.0:
        raise ValueError('air_tuck 的 amount 必须在 0..1 之间')
    t = float(amount)
    out = pose_from(base)
    for side in _SIDES:
        th, sh, ft = ('thigh_' + side, 'shin_' + side, 'foot_' + side)
        out = pose_from(out, **{
            th: {'pitch': _number(out, th) + (80.0 - _number(out, th)) * t},
            sh: {'pitch': _number(out, sh) + (-110.0 - _number(out, sh)) * t},
            ft: {'pitch': _number(out, ft) + (0.0 - _number(out, ft)) * t},
        })
    return out


def landing_absorb(base, depth=0.06):
    """从 base 姿势返回新姿势，depth 为下沉米数 0..0.4。生成落地缓冲姿势，骨盆下沉并让前掌先承受冲击。"""
    if not isinstance(depth, (int, float)) or not 0.0 <= depth <= 0.4:
        raise ValueError('landing_absorb 的 depth 必须在 0..0.4 m 之间')
    x, y, z = _pelvis_loc(base)
    p = pose_from(base, pelvis={'loc': (x, y, z - float(depth))})
    for side in _SIDES:
        p = pose_from(p, **{
            'thigh_' + side: _number(base, 'thigh_' + side) + 12,
            'shin_' + side: _number(base, 'shin_' + side) - 18,
            **({'toe_' + side: 0} if 'toe_' + side in BONE_NAMES else {}),
        })
    return p


def jump_keys(stance, length, apex=None):
    """输入站姿字典，返回 make_action 关键帧。length 为整数帧，至少 9。前 4 帧预跳，顶点 apex 从 0 计，默认 length // 2，须满足 4 ≤ apex < length − 1。末帧准备接地。"""
    if type(length) is not int or length < 9:
        raise ValueError('jump 至少 9 帧')
    apex = length // 2 if apex is None else apex
    if type(apex) is not int or not 4 <= apex < length - 1:
        raise ValueError('顶点须在预跳后、末帧前')
    push = toe_push(toe_push(stance, 'L'), 'R')
    prep = toe_push(toe_push(stance, 'L', 12), 'R', 12)
    return [(1, pose_from(stance), 'ease_in'), (3, takeoff_crouch(stance), 'linear'),
            (4, push, 'ease_out'), (apex + 1, air_tuck(stance, .7), 'ease_in'),
            (length, prep, 'linear')]


def landing_keys(stance):
    """从站姿字典返回独立的 3 帧落地关键帧。第 1 帧前掌触地，第 2 帧屈膝，第 3 帧回弹。"""
    first = toe_push(toe_push(stance, 'L', 12), 'R', 12)
    return [(1, first, 'linear'), (2, landing_absorb(stance), 'linear'), (3, pose_from(stance), 'linear')]


def idle_keys(style, length=None):
    """输入 stance_profile 字典，返回待机关键帧。整数 length ≥ 3，默认 max(12, round(60 / tempo))。"""
    style = dict(style or stance_profile())
    if length is None:
        length = max(12, round(60.0 / style.get('tempo', 1.0)))
    if not isinstance(length, int) or length < 3:
        raise ValueError('idle_keys 的 length 至少是 3 帧整数')
    base = _profile_pose(style)
    x, y, z = _pelvis_loc(base)
    keys = []
    for i in range(length):
        phase = 2 * math.pi * i / length
        wave = math.sin(phase)
        bounce = style['bounce']
        p = pose_from(base, pelvis={'loc': (x + wave * bounce * .65, y,
                                           z - bounce * (1 - math.cos(phase)) / 2)},
                      chest=_number(base, 'chest') + wave * bounce * 65,
                      head=_number(base, 'head') - wave * bounce * 45)
        for side, sign in [('L', 1), ('R', -1)]:
            arm = 'upperArm_' + side
            p = pose_from(p, **{arm: _number(base, arm) + sign * wave * bounce * 105})
        keys.append((i + 1, _plant(style, p), 'linear'))
    return keys


def walk_keys(style, forward=True, length=None):
    """输入 stance_profile 字典，返回行走关键帧。forward 为假时后退。整数 length ≥ 4，默认 max(8, round(30 / tempo))。步幅超过腿长报 ValueError。按 bodyStats 的整数速度反向补偿。摆动相三次插值，跨周期不重复首帧。"""
    style = dict(style or stance_profile())
    if length is None:
        length = max(8, round(30 / style['tempo']))
    if type(length) is not int or length < 4:
        raise ValueError('walk_keys 至少 4 帧')
    body = STATE['body']
    speed = tdiv((1000 + tdiv(body['leg'] - 1000, 2)) * 1000, body['height'])
    step = tdiv((40 if forward else -32) * speed, 1000) / 1000
    base = _profile_pose(style)
    half = length // 2
    h = body['height'] / 1000
    reach = .85 * h * body['leg'] / 1000
    dx = abs(step) * (length - half) / 2
    if dx >= reach:
        raise ValueError('步幅超过腿长，请缩短周期')
    drop = max(style['crouch'], reach - math.sqrt(reach ** 2 - dx ** 2) + .01)
    def ankle(t, support):
        u = max(0, t - support) / (length - support)
        x = step * (support / 2 - t + length * u * u * (3 - 2 * u))
        return (x, h * (.1 + .075 * math.sin(math.pi * u) ** 2))
    keys = []
    for i in range(length):
        z = -drop + style['bounce'] * math.sin(2 * math.pi * i / length) ** 2
        swing = math.sin(2 * math.pi * i / length) * (1 if style['lead'] == 'L' else -1)
        pose = pose_from(base, pelvis={'loc': (0, 0, z)},
                         upperArm_L=_number(base, 'upperArm_L') + 6 * swing,
                         upperArm_R=_number(base, 'upperArm_R') - 6 * swing,
                         chest={'yaw': _angle(base, 'chest', 'yaw') - swing * 5})
        first, other = ankle(i, half), ankle((i - half) % length, length - half)
        if style['lead'] == 'R':
            first, other = other, first
        keys.append((i + 1, legs(pose, l=first, r=other), 'linear'))
    return keys


def walk_lock_spans(length, first='L'):
    """返回两相支撑脚的帧范围，供世界坐标漂移检查使用，不能再套原地踝锁。"""
    if not isinstance(length, int) or length < 4:
        raise ValueError('walk_lock_spans 的 length 至少是 4 帧整数')
    if first not in _SIDES:
        raise ValueError("walk_lock_spans 的 first 只能是 'L' 或 'R'")
    other = 'R' if first == 'L' else 'L'
    half = max(2, length // 2)
    return {first: (1, half), other: (half + 1, length)}


def walk_root_delta(frames, speed=0.04, forward=True):
    """计算移动时的根位移，用于足底世界锁定的反向补偿。"""
    if not isinstance(frames, int) or frames < 0:
        raise ValueError('walk_root_delta 的 frames 必须是非负整数')
    if not isinstance(speed, (int, float)) or speed < 0:
        raise ValueError('walk_root_delta 的 speed 必须是非负数')
    return (1.0 if forward else -1.0) * float(frames) * float(speed)


def block_keys(style, crouch=False, length=None):
    """输入 stance_profile 字典，返回防御关键帧。crouch 为真时蹲防。整数 length ≥ 2，默认 max(4, round(10 / tempo))。"""
    style = dict(style or stance_profile())
    if length is None:
        length = max(4, round(10.0 / style.get('tempo', 1.0)))
    if not isinstance(length, int) or length < 2:
        raise ValueError('block_keys 的 length 至少是 2 帧整数')
    depth = style['crouch'] + (.18 if crouch else 0)
    base = _profile_pose(style, crouch=depth)
    lead, rear = style['lead'], 'R' if style['lead'] == 'L' else 'L'
    guard = pose_from(base, spine=_number(base, 'spine') + (14 if crouch else 3),
                      head=_number(base, 'head') + 7,
                      **{'upperArm_' + lead: 62 if crouch else 54,
                         'foreArm_' + lead: 85 if crouch else 105,
                         'upperArm_' + rear: 38 if crouch else 45,
                         'foreArm_' + rear: 110 if crouch else 120})
    keys = []
    for i in range(length):
        # 进入防御的第一帧就护住头部，随后屈膝卸力再回稳。
        absorb = math.sin(math.pi * i / (length - 1)) ** 2
        p = pose_from(guard, pelvis={'loc': (-.035 * absorb, 0, -depth - .025 * absorb)},
                      chest=_number(guard, 'chest') - 5 * absorb)
        keys.append((i + 1, _plant(style, p), 'linear'))
    return keys
