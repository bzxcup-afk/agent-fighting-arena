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
    axis = _pitch_axis(d)
    if bone.name.startswith('clavicle_'):
        axis = FORWARD if bone.name.endswith('_L') else -FORWARD
    _check_joint(bone.name, pitch, yaw, roll)
    r = (Quaternion(UP, math.radians(yaw))
         @ Quaternion(axis, math.radians(pitch))
         @ Quaternion(d, math.radians(roll)))
    if c is not None:
        r = r @ c if bone.name.startswith('upperArm_') else c.inverted() @ r @ c
    rest = bone.matrix_local.to_quaternion()
    return rest.inverted() @ r @ rest


def _check_joint(name, pitch, yaw, roll):
    if name in ('clavicle_L', 'clavicle_R'):
        if not (abs(pitch) <= 15 and abs(yaw) <= 15 and roll == 0):
            raise ValueError('%s 要求 pitch/yaw 在 ±15° 内，roll 为 0' % name)
    elif name in ('toe_L', 'toe_R'):
        if not (-10 <= pitch <= 40 and yaw == roll == 0):
            raise ValueError('%s 要求 pitch 在 -10..40° 内，yaw/roll 为 0' % name)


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
            spec = out.setdefault(name, {})
            spec.update(v)
            _check_joint(name, spec.get('pitch', 0), spec.get('yaw', 0), spec.get('roll', 0))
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


def _number(base, bone, key, default=0.0):
    """读出姿势里的一个角度，缺省骨骼按静止姿态处理。"""
    value = base.get(bone, {}).get(key, default)
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ValueError('骨骼 %s 的 %s 必须是数字，收到 %r' % (bone, key, value))
    return float(value)


def _pelvis_loc(base):
    value = base.get('pelvis', {}).get('loc', (0.0, 0.0, 0.0))
    if not isinstance(value, (tuple, list)) or len(value) != 3:
        raise ValueError('骨骼 pelvis 的 loc 必须是三个数字，收到 %r' % (value,))
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value):
        raise ValueError('骨骼 pelvis 的 loc 必须是三个数字，收到 %r' % (value,))
    return tuple(float(v) for v in value)


def _side(side):
    if side not in ('L', 'R'):
        raise ValueError("side 必须是 'L' 或 'R'")
    return side


def anticipation(base, distance=0.05, crouch=0.03, twist=-12.0, lean=-4.0):
    """生成攻击蓄势姿势：骨盆后撤、下沉，躯干反拧并给头颈补偿。

    ``distance`` 和 ``crouch`` 是米，``twist``、``lean`` 是角度。函数只在
    ``base`` 上叠加变化，适合直接作为 make_action 的前摇关键帧。
    """
    if distance < 0 or crouch < 0:
        raise ValueError('distance 和 crouch 不能为负数')
    x, y, z = _pelvis_loc(base)
    p = pose_from(base, pelvis={'loc': (x - float(distance), y, z - float(crouch))})
    return torso_twist(p, twist, lean=lean)


def weight_shift(base, side='R', amount=0.04, lift=0.0):
    """把骨盆重心移向 ``side``，可同时轻微抬高或下沉骨盆。"""
    _side(side)
    if amount < 0:
        raise ValueError('amount 不能为负数')
    x, y, z = _pelvis_loc(base)
    y += (-1.0 if side == 'R' else 1.0) * float(amount)
    return pose_from(base, pelvis={'loc': (x, y, z + float(lift))})


def torso_twist(base, degrees, lean=0.0):
    """让躯干转向攻击方向，并用颈部和头部抵消部分转动。

    正值表示右肩向前，与角色制作示例中的 ``twist`` 语义一致。
    """
    d = float(degrees)
    l = float(lean)
    p = pose_from(
        base,
        spine={'pitch': _number(base, 'spine', 'pitch') + l,
               'yaw': _number(base, 'spine', 'yaw') + d * 0.4},
        chest={'pitch': _number(base, 'chest', 'pitch') + l * 0.5,
               'yaw': _number(base, 'chest', 'yaw') + d * 0.6},
        neck={'yaw': _number(base, 'neck', 'yaw') - d * 0.4},
        head={'yaw': _number(base, 'head', 'yaw') - d * 0.6},
    )
    return p


def foot_pivot(base, side='R', degrees=20.0):
    """旋转支撑脚，保持脚踝动作与身体重心解耦。"""
    side = _side(side)
    bone = 'foot_' + side
    return pose_from(base, **{bone: {'yaw': _number(base, bone, 'yaw') + float(degrees)}})


def follow_through(base, side='R', degrees=8.0, lean=0.0):
    """生成命中后的惯性姿势：躯干继续沿攻击侧转动少量角度。"""
    side = _side(side)
    return torso_twist(base, float(degrees) if side == 'R' else -float(degrees), lean=lean)


def recover_pose(start, target, progress=1.0):
    """在 ``start`` 和 ``target`` 两套姿势之间插值，供收招关键帧使用。"""
    t = float(progress)
    if not 0.0 <= t <= 1.0:
        raise ValueError('progress 必须在 0..1 之间')
    out = {}
    for bone in sorted(set(start) | set(target)):
        keys = set(start.get(bone, {})) | set(target.get(bone, {}))
        spec = {}
        for key in keys:
            a = start.get(bone, {}).get(key, (0.0, 0.0, 0.0) if key == 'loc' else 0.0)
            b = target.get(bone, {}).get(key, (0.0, 0.0, 0.0) if key == 'loc' else 0.0)
            if key == 'loc':
                if not (isinstance(a, (tuple, list)) and isinstance(b, (tuple, list)) and len(a) == 3 and len(b) == 3):
                    raise ValueError('骨骼 %s 的 loc 必须都是三个数字' % bone)
                spec[key] = tuple(float(x) + (float(y) - float(x)) * t for x, y in zip(a, b))
            else:
                if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in (a, b)):
                    raise ValueError('骨骼 %s 的 %s 必须都是数字' % (bone, key))
                spec[key] = float(a) + (float(b) - float(a)) * t
        if spec:
            out[bone] = spec
    return out


def check_action(action, active=None, spawn=None):
    """检查动作导出所需的帧范围和标记，返回错误字符串列表。"""
    errors = []
    start, end = action.frame_range
    if abs(start - 1.0) > 1e-6:
        errors.append('动作 %s 的起始帧必须是 1' % action.name)
    if end < start + 1:
        errors.append('动作 %s 至少需要 2 帧' % action.name)
    markers = {m.name: float(m.frame) for m in action.pose_markers}
    for name, frame in markers.items():
        if frame < start or frame > end:
            errors.append('动作 %s 的标记 %s 超出帧范围' % (action.name, name))
    if active is not None:
        want = {'active_start': float(active[0]), 'active_end': float(active[1])}
        for name, frame in want.items():
            if markers.get(name) != frame:
                errors.append('动作 %s 缺少正确的 %s 标记' % (action.name, name))
    if spawn is not None and markers.get('spawn') != float(spawn):
        errors.append('动作 %s 缺少正确的 spawn 标记' % action.name)
    return errors


def assert_action(action, active=None, spawn=None):
    """动作检查失败时抛出适合构建日志阅读的异常。"""
    errors = check_action(action, active=active, spawn=spawn)
    if errors:
        raise ValueError('；'.join(errors))
    return action


def _action_pose_samples(obj, action):
    """在不改变调用者动作状态的前提下，按整帧采样动作骨骼。"""
    if obj.animation_data is None:
        obj.animation_data_create()
    ad = obj.animation_data
    old_action, old_nla = ad.action, ad.use_nla
    old_frame = bpy.context.scene.frame_current
    ad.use_nla = False
    ad.action = action
    start, end = int(round(action.frame_range[0])), int(round(action.frame_range[1]))
    samples = {}
    try:
        for frame in range(start, end + 1):
            bpy.context.scene.frame_set(frame)
            bpy.context.view_layer.update()
            samples[frame] = {
                name: (obj.matrix_world @ pb.head.copy(), obj.matrix_world @ pb.tail.copy(),
                       pb.rotation_quaternion.copy())
                for name, pb in obj.pose.bones.items()
            }
    finally:
        ad.action = old_action
        ad.use_nla = old_nla
        bpy.context.scene.frame_set(old_frame)
    return samples


def inspect_action_motion(obj, action, support_spans=None, jump_degrees=120.0, root_step=0.0):
    """离线检查动作的足底漂移、关节突变和首尾连续性。

    ``support_spans`` 是 ``{'L': (开始帧, 结束帧)}``，只在指定支撑脚区间
    内报告脚踝或 L_toe/R_toe 跖球漂移。root_step 是每帧有符号前进米数。
    漂移是补偿根位移后相对区间首帧的最大距离（米），脚踝测 XZ，前掌测 XYZ。返回值适合写入检查日志，不会修改动作或场景状态。
    """
    samples = _action_pose_samples(obj, action)
    frames = sorted(samples)
    first, last = samples[frames[0]], samples[frames[-1]]
    first_last = 0.0
    for name in first:
        first_last = max(first_last, (first[name][0] - last[name][0]).length,
                         (first[name][1] - last[name][1]).length,
                         first[name][2].rotation_difference(last[name][2]).angle)

    # 仅报告接缝前后的速度差（米/帧），刻意停顿不阻断构建。
    seam = {}
    if len(frames) >= 3:
        for name in first:
            before = last[name][0] - samples[frames[-2]][name][0]
            after = samples[frames[1]][name][0] - first[name][0]
            seam[name] = (after - before).length
    spans = support_spans or {}
    foot_drift = {}
    for side, span in spans.items():
        leg = _side(side.removesuffix('_toe'))
        bone = ('toe_' if side.endswith('_toe') else 'foot_') + leg
        f0, f1 = (int(span[0]), int(span[1]))
        if f0 not in samples or f1 not in samples or f0 > f1:
            foot_drift[side] = None
            continue
        origin = samples[f0][bone][0]
        # 原地踝锁只约束侧视平面。转髋时前掌需要同时检查深度。
        foot_drift[side] = max(
            Vector(((samples[f][bone][0].x - origin.x + (f - f0) * root_step),
                    (samples[f][bone][0].y - origin.y) if side.endswith('_toe') else 0,
                    (samples[f][bone][0].z - origin.z))).length
            for f in range(f0, f1 + 1))

    jumps = []
    limit = math.radians(float(jump_degrees))
    for a, b in zip(frames, frames[1:]):
        for name in samples[a]:
            angle = samples[a][name][2].rotation_difference(samples[b][name][2]).angle
            if angle > limit:
                jumps.append({'bone': name, 'from': a, 'to': b, 'degrees': math.degrees(angle)})
    return {
        'action': action.name,
        'frames': (frames[0], frames[-1]),
        'foot_drift': foot_drift,
        'joint_jumps': jumps,
        'first_last_error': first_last,
        'seam_velocity_delta': seam,
    }


def assert_action_motion(obj, action, support_spans=None, foot_tolerance=0.02,
                         jump_degrees=120.0, loop=False):
    """对离线动作检查设门槛，失败时抛出包含骨骼和帧号的异常。"""
    report = inspect_action_motion(obj, action, support_spans=support_spans,
                                   jump_degrees=jump_degrees)
    errors = []
    for side, drift in report['foot_drift'].items():
        if drift is None:
            errors.append('%s 支撑脚区间超出动作范围' % side)
        elif drift > foot_tolerance:
            errors.append('%s 支撑脚漂移 %.4fm，超过 %.4fm' % (side, drift, foot_tolerance))
    if report['joint_jumps']:
        j = report['joint_jumps'][0]
        errors.append('%s 在 %d→%d 帧突变 %.1f°' % (j['bone'], j['from'], j['to'], j['degrees']))
    if loop and report['first_last_error'] > foot_tolerance:
        errors.append('首尾姿态差 %.4f，超过 %.4f' % (report['first_last_error'], foot_tolerance))
    if errors:
        raise ValueError('；'.join(errors))
    return report


def check_mirror_pose(obj, pose, tolerance=1e-4):
    """应用姿势及其镜像，检查骨骼世界坐标是否关于 XZ 平面对称。"""
    apply_pose(obj, pose)
    bpy.context.view_layer.update()
    names = set(obj.pose.bones.keys())
    before = {name: (obj.matrix_world @ pb.head.copy(), obj.matrix_world @ pb.tail.copy())
              for name, pb in obj.pose.bones.items()}
    mirrored = mirror_pose(pose)
    apply_pose(obj, mirrored)
    bpy.context.view_layer.update()
    after = {name: (obj.matrix_world @ pb.head.copy(), obj.matrix_world @ pb.tail.copy())
             for name, pb in obj.pose.bones.items()}
    max_error = 0.0
    for name in names:
        other = _SIDE.sub(lambda g: '_' + ('R' if g.group(1) == 'L' else 'L'), name)
        if other not in before:
            continue
        for i in (0, 1):
            expected = before[other][i].copy()
            expected.y = -expected.y
            max_error = max(max_error, (after[name][i] - expected).length)
    apply_pose(obj, {})
    return {'ok': max_error <= tolerance, 'max_error': max_error}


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


def _sample_shoulders(obj, action, length):
    """四元数分量插值会引入额外滚转。逐帧还原为绕 Z 前送、绕 X 抬肩。"""
    bones = [obj.pose.bones.get('clavicle_' + side) for side in 'LR']
    if not all(bones):
        return
    curves = {}
    for fc in _fcurves(action):
        if 'clavicle_' in fc.data_path:
            curves.setdefault(fc.data_path, {})[fc.array_index] = fc
    for pb in bones:
        track = curves[pb.path_from_id('rotation_quaternion')]
        if not any(abs(k.co.y) > 1e-6 for i in (1, 2, 3) for k in track[i].keyframe_points):
            continue
        rest = pb.bone.matrix_local.to_quaternion()
        sign = 1 if pb.name.endswith('_L') else -1
        values = []
        for f in range(1, length + 1):
            q = Quaternion(tuple(track[i].evaluate(f) for i in range(4))).normalized()
            e = (rest @ q @ rest.inverted()).to_euler('XYZ')
            pitch, yaw = sign * math.degrees(e.x), math.degrees(e.z)
            if max(abs(pitch), abs(yaw)) > 15.01:
                raise ValueError('%s %s 第 %d 帧锁骨插值超限' % (action.name, pb.name, f))
            values.append(local_rotation(pb.bone, max(-15, min(15, pitch)), max(-15, min(15, yaw))))
        for f, q in enumerate(values, 1):
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)


def make_action(name, length, keys, active=None, spawn=None, lock=None):
    """创建动作：帧 1..length（60 fps）。keys 是 (帧, 姿势) 或 (帧, 姿势, 缓动)；姿势可用 kit.prev(...) 沿用上一键；缓动作用于本键到下一键：linear / constant / ease_in / ease_out / snap，不写 = Bezier。lock={'L': (开始, 结束)} 让这只脚在该帧段锁地（逐帧重解腿，脚掌放平）。
    v2 支持 L_toe/R_toe，锁定 toe 骨头端的三维位置。区间含两端，同侧不得同时锁脚踝和前掌，否则报 ValueError。"""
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
        try:
            apply_pose(obj, pose)
        except ValueError as exc:
            raise ValueError('%s 第 %d 帧：%s' % (name, frame, exc)) from exc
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
    _sample_shoulders(obj, act, length)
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
