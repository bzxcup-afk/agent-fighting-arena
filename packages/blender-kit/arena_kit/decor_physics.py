from math import isfinite

import bpy
from mathutils import Quaternion, Vector

from .decor import DECOR_PREFIX, LOOPING
from .skeleton import armature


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

    def __init__(self, obj, bones):
        self.bones = bones
        self.rest = [bones[0].head_local.copy()] + [b.tail_local.copy() for b in bones]
        self.length = [b.length for b in bones]
        pb = obj.pose.bones[bones[0].name]
        self.k, self.c, self.g = pb['arena_stiffness'], pb['arena_damping'], pb['arena_gravity']

    def reset(self, T):
        self.x = [T @ p for p in self.rest]
        self.v = [Vector() for _ in self.rest]

    def step(self, T, dt):
        target = [T @ p for p in self.rest]
        self.x[0] = target[0]
        for i in range(1, len(self.x)):
            a = (target[i] - self.x[i]) * self.k - self.v[i] * self.c + Vector((0.0, 0.0, -self.g))
            self.v[i] = self.v[i] + a * dt
            old = self.x[i].copy()
            d = self.x[i] + self.v[i] * dt - self.x[i - 1]
            self.x[i] = self.x[i - 1] + d.normalized() * self.length[i - 1] if d.length > 1e-9 else target[i]
            self.v[i] = (self.x[i] - old) / dt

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
    anchors = {}
    for frame in frames:
        scene.frame_set(frame)
        anchors[frame] = {name: obj.pose.bones[name].matrix @ inverse for name, inverse in anchors_by_name.items()}
    result = {frame: {} for frame in frames}
    looping = act.name in LOOPING and len(frames) > 1
    for chain in chains:
        anchor = chain[0].parent.name
        spring = _Spring(obj, chain)
        spring.reset(anchors[frames[0]][anchor])
        if looping:
            for _ in range(4):
                for frame in frames[:-1]:
                    spring.step(anchors[frame][anchor], dt)
        for frame in frames:
            matrix = anchors[frame][anchor]
            spring.step(matrix, dt)
            result[frame].update(spring.local_rotations(matrix))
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
