from math import isfinite

import bpy
from mathutils import Quaternion, Vector

from .decor import DECOR_PREFIX, LOOPING
from .skeleton import armature

# 装饰链的碰撞体：腿部胶囊（骨名, 半径 m）和地面高度 m。裙摆被腿推开、不沉到地下。
# 每对“链节 × 胶囊”的有效半径不超过静止姿势下两者的距离，所以静止姿势不受影响，
# 动作中腿只是不能比静止时更贴近链节。
LEG_COLLIDERS = (('thigh_L', 0.085), ('thigh_R', 0.085), ('shin_L', 0.065), ('shin_R', 0.065))
FLOOR = 0.01
SETTLE_STEPS = 60  # 非循环动作开烘前在首帧姿态上静置的步数（1 s）
_SLACK = 0.002


def _closest(p0, p1, q0, q1):
    """线段 p0p1 与 q0q1 的最近点参数 (s, t)，各在 [0, 1]。"""
    d1, d2, r = p1 - p0, q1 - q0, p0 - q0
    a, e, f = d1.dot(d1), d2.dot(d2), d2.dot(r)
    if a <= 1e-12 and e <= 1e-12:
        return 0.0, 0.0
    if a <= 1e-12:
        return 0.0, min(1.0, max(0.0, f / e))
    c = d1.dot(r)
    if e <= 1e-12:
        return min(1.0, max(0.0, -c / a)), 0.0
    b = d1.dot(d2)
    den = a * e - b * b
    s = min(1.0, max(0.0, (b * f - c * e) / den)) if den > 1e-12 else 0.0
    t = (b * s + f) / e
    if t < 0.0:
        t, s = 0.0, min(1.0, max(0.0, -c / a))
    elif t > 1.0:
        t, s = 1.0, min(1.0, max(0.0, (b - c) / a))
    return s, t


def _seg_dist(p0, p1, q0, q1):
    s, t = _closest(p0, p1, q0, q1)
    return ((p0 + (p1 - p0) * s) - (q0 + (q1 - q0) * t)).length


def _colliders(obj):
    """本骨架有的腿部胶囊：[(骨名, 半径, 静止头, 静止尾)]。"""
    out = []
    for name, radius in LEG_COLLIDERS:
        bone = obj.data.bones.get(name)
        if bone is not None:
            out.append((name, radius, bone.head_local.copy(), bone.tail_local.copy()))
    return out


def _chains(obj):
    """每条装饰链的骨骼列表（从挂在标准骨下的第一节开始），按名字排序。"""
    out = []
    for bone in obj.data.bones:
        if not bone.name.startswith(DECOR_PREFIX):
            continue
        if bone.parent is None:
            raise ValueError(f'装饰骨 {bone.name} 缺少父骨，请用 kit.add_decor_chain 创建')
        if bone.parent.name.startswith(DECOR_PREFIX):
            continue
        chain = [bone]
        while True:
            children = [child for child in chain[-1].children if child.name.startswith(DECOR_PREFIX)]
            if not children:
                break
            if len(children) > 1:
                raise ValueError(f'装饰骨 {chain[-1].name} 不能有分支，请分别创建装饰链')
            chain.append(children[0])
        out.append(chain)
    return sorted(out, key=lambda c: c[0].name)


class _Spring:
    """一条链的质点弹簧：每个关节被拉向“刚性跟随”时的位置，再按骨长约束。半隐式欧拉，纯浮点，可复现。"""

    def __init__(self, obj, bones, colliders=()):
        self.bones = bones
        self.rest = [bones[0].head_local.copy()] + [b.tail_local.copy() for b in bones]
        self.length = [b.length for b in bones]
        pb = obj.pose.bones[bones[0].name]
        self.k, self.c, self.g = pb['arena_stiffness'], pb['arena_damping'], pb['arena_gravity']
        # radius[k][j]：第 k 节对第 j 个胶囊的有效半径（None = 静止时已贴得太近，不检测）
        self.radius = []
        for k in range(len(bones)):
            row = []
            for _, r, h, t in colliders:
                limit = min(r, _seg_dist(self.rest[k], self.rest[k + 1], h, t) - _SLACK)
                row.append(limit if limit > 0.005 else None)
            self.radius.append(row)
        self.floor = [min(FLOOR, p.z - _SLACK) for p in self.rest]
        self.push = 0.0  # 烘焙中最大的单次推开距离（m），供报告

    def reset(self, T):
        self.x = [T @ p for p in self.rest]
        self.v = [Vector() for _ in self.rest]

    def step(self, T, dt, capsules=(), center=None):
        target = [T @ p for p in self.rest]
        self.x[0] = target[0]
        for i in range(1, len(self.x)):
            a = (target[i] - self.x[i]) * self.k - self.v[i] * self.c + Vector((0.0, 0.0, -self.g))
            self.v[i] = self.v[i] + a * dt
            old = self.x[i].copy()
            d = self.x[i] + self.v[i] * dt - self.x[i - 1]
            self.x[i] = self.x[i - 1] + d.normalized() * self.length[i - 1] if d.length > 1e-9 else target[i]
            free = self.x[i].copy()
            if capsules:
                self._collide(i, capsules, target[i], center)
            # 碰撞纠正只改位置、不计入速度（否则从地下一步推回地面会变成几十 m/s 的上抛），
            # 并去掉朝障碍物里的分量，相当于非弹性接触
            self.v[i] = (free - old) / dt
            fix = self.x[i] - free
            if fix.length > 1e-9:
                n = fix.normalized()
                into = self.v[i].dot(n)
                if into < 0.0:
                    self.v[i] = self.v[i] - n * into

    def _collide(self, i, capsules, fallback, center=None):
        """把第 i-1 节（x[i-1] → x[i]）推出腿部胶囊、抬到地面以上；绕 x[i-1] 转动，节长不变。

        有身体中心时沿“中心竖线 → 节上最近点”的水平方向往外推，裙子被膝盖顶成帐篷状；
        若沿胶囊最近方向推，膝盖正前方两侧的裙列会被分别推向左右，裙子从中间裂开。"""
        p0, length = self.x[i - 1], self.length[i - 1]
        for _ in range(2):
            moved = False
            for (h, t), r in zip(capsules, self.radius[i - 1]):
                if r is None:
                    continue
                p1 = self.x[i]
                s, u = _closest(p0, p1, h, t)
                on_seg, on_cap = p0 + (p1 - p0) * s, h + (t - h) * u
                gap = on_seg - on_cap
                dist = gap.length
                if dist >= r:
                    continue
                n = gap / dist if dist > 1e-9 else (p1 - on_cap).normalized()
                amount = r - dist
                if center is not None:
                    radial = Vector((on_seg.x - center.x, on_seg.y - center.y, 0.0))
                    if radial.length > 1e-6:
                        radial.normalize()
                        b = gap.dot(radial)  # 解 |gap + δ·radial| = r 的正根
                        disc = b * b - gap.dot(gap) + r * r
                        if disc >= 0.0:
                            n, amount = radial, -b + disc ** 0.5
                self.push = max(self.push, r - dist)
                d = p1 + n * (amount / max(s, 0.25)) - p0
                self.x[i] = p0 + d.normalized() * length if d.length > 1e-9 else fallback
                moved = True
            if self.x[i].z < self.floor[i] - 1e-9:
                self.push = max(self.push, self.floor[i] - self.x[i].z)
                drop = p0.z - self.floor[i]
                if drop >= length:  # 地面够不着：保持方向（节尾仍在地面以上）
                    pass
                else:  # 在以 x[i-1] 为心、节长为半径的球面上取高度等于地面、水平方向不变的点
                    flat = Vector((self.x[i].x - p0.x, self.x[i].y - p0.y, 0.0))
                    if flat.length < 1e-9:
                        flat = Vector((fallback.x - p0.x, fallback.y - p0.y, 0.0))
                    if flat.length < 1e-9:
                        flat = Vector((1.0, 0.0, 0.0))
                    self.x[i] = p0 + flat.normalized() * (max(0.0, length * length - drop * drop) ** 0.5) + Vector((0.0, 0.0, -drop))
                moved = True
            if not moved:
                break

    def local_rotations(self, T):
        """各节的 pose 局部四元数，约定同 pose.local_rotation：posed = 父骨增量 · r · rest。"""
        out, delta = {}, T.to_quaternion()
        for i, b in enumerate(self.bones):
            cur = delta @ (b.tail_local - b.head_local).normalized()
            s = cur.rotation_difference((self.x[i + 1] - self.x[i]).normalized())
            r = delta.inverted() @ s @ delta
            rest = b.matrix_local.to_quaternion()
            out[b.name] = rest.inverted() @ r @ rest
            delta = s @ delta
        return out


def _remove_decor_curves(act):
    """删掉动作里装饰骨的曲线（兼容旧 API 与 Blender 4.4+ 的分层动作，与 pose._fcurves 对称）。"""
    try:
        curves = act.fcurves
    except AttributeError:
        if not act.slots:
            return
        from bpy_extras import anim_utils
        curves = anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves
    for fc in list(curves):
        if not (fc.data_path.startswith(f'pose.bones["{DECOR_PREFIX}')
                and fc.data_path.endswith('].rotation_quaternion')):
            continue
        curves.remove(fc)


def bake_decor_physics(dt=1.0 / 60.0):
    """逐帧烘焙装饰骨摆动。循环动作先预热，再平滑闭合首尾。返回烘焙的动作数。"""
    if not isfinite(dt) or dt <= 0:
        raise ValueError('装饰骨烘焙步长必须为有限正数')
    obj = armature()
    chains = _chains(obj)
    if not chains:
        return 0
    scene = bpy.context.scene
    ad = obj.animation_data or obj.animation_data_create()
    previous_action, previous_nla = ad.action, ad.use_nla
    previous_frame, previous_subframe = scene.frame_current, scene.frame_subframe
    ad.use_nla = False
    try:
        actions = sorted(bpy.data.actions, key=lambda action: action.name)
        for act in actions:
            _bake_action(obj, act, chains, dt)
        return len(actions)
    finally:
        ad.action = previous_action
        ad.use_nla = previous_nla
        scene.frame_set(previous_frame, subframe=previous_subframe)


def _bake_action(obj, act, chains, dt):
    scene = bpy.context.scene
    ad = obj.animation_data
    anchors_by_name = {chain[0].parent.name: chain[0].parent.matrix_local.inverted() for chain in chains}
    frames = range(int(act.frame_range[0]), int(act.frame_range[1]) + 1)
    ad.action = act
    colliders = _colliders(obj)
    anchors, capsules, centers = {}, {}, {}
    for frame in frames:
        scene.frame_set(frame)
        anchors[frame] = {name: obj.pose.bones[name].matrix @ inverse for name, inverse in anchors_by_name.items()}
        capsules[frame] = [(obj.pose.bones[name].head.copy(), obj.pose.bones[name].tail.copy()) for name, *_ in colliders]
        centers[frame] = obj.pose.bones['pelvis'].head.copy() if 'pelvis' in obj.pose.bones else None
    result = {frame: {} for frame in frames}
    looping = act.name in LOOPING and len(frames) > 1
    push = 0.0
    for chain in chains:
        anchor = chain[0].parent.name
        spring = _Spring(obj, chain, colliders)
        spring.reset(anchors[frames[0]][anchor])
        if looping:
            for _ in range(4):
                for frame in frames[:-1]:
                    spring.step(anchors[frame][anchor], dt, capsules[frame], centers[frame])
        else:  # 在首帧姿态上静置稳定（如起身从坐地开始，裙摆先铺到地上），首帧不从刚性姿态硬弹出
            first = frames[0]
            for _ in range(SETTLE_STEPS):
                spring.step(anchors[first][anchor], dt, capsules[first], centers[first])
        spring.push = 0.0
        for frame in frames:
            matrix = anchors[frame][anchor]
            spring.step(matrix, dt, capsules[frame], centers[frame])
            result[frame].update(spring.local_rotations(matrix))
        push = max(push, spring.push)
    if push > 0.0:
        print('ARENA_DECOR_COLLIDE %s %.3f' % (act.name, push))
    if looping:
        _close_loop(frames, result)

    _remove_decor_curves(act)
    last = {}
    for frame in frames:
        for name, rotation in sorted(result[frame].items()):
            if name in last and last[name].dot(rotation) < 0:
                rotation = -rotation  # 保持四元数符号连续
            last[name] = rotation
            bone = obj.pose.bones[name]
            bone.rotation_quaternion = rotation
            bone.keyframe_insert('rotation_quaternion', frame=frame, group=name)


def _close_loop(frames, rotations):
    """将预热后残留的角差分摊到收尾，避免最后一帧接第一帧时突然跳动。"""
    last = frames[-1]
    span = max(1, len(frames) // 4)
    identity = Quaternion()
    for name, first in rotations[frames[0]].items():
        end = rotations[last][name]
        correction = end.inverted() @ (first if end.dot(first) >= 0 else -first)
        for k in range(1, span):
            frame = last - span + k
            t = k / span
            rotations[frame][name] @= identity.slerp(correction, t * t * (3 - 2 * t))
        rotations[last][name] = first.copy()
