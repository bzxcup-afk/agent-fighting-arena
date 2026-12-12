import bpy
from mathutils import Vector

from .state import STATE, reset_state
from .skeleton_data import SKELETON

ARMATURE = 'Armature'
BONE_NAMES = [b['name'] for b in SKELETON['bones']]


def reset():
    """清空为空场景，60 fps，并清零构建状态。"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.render.fps_base = 1.0
    scene.frame_start = 1
    reset_state()


def new_fighter(body=None, rest_pose='arms-down', profile='standard'):
    """按体型（千分整数，None = 标准）、静止姿态和视觉档位创建锁定的骨架，返回骨架物体。"""
    from .body import PROFILES, STANDARD, scale_skeleton
    if profile not in PROFILES:
        raise ValueError('visualProfile 只能是 %s，收到 %r' % ('、'.join(PROFILES), profile))
    if rest_pose == 'a-pose' and profile != 'showcase':
        raise ValueError('restPose 为 a-pose 时 visualProfile 必须是 showcase')
    body = dict(body or STANDARD)
    bones = scale_skeleton(body, rest_pose)
    STATE['body'] = body
    STATE['rest_pose'] = rest_pose
    STATE['profile'] = profile
    arm = bpy.data.armatures.new(ARMATURE)
    arm['arena_rest_pose'] = rest_pose
    obj = bpy.data.objects.new(ARMATURE, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    deform = {b['name']: b['deform'] for b in SKELETON['bones']}
    for b in bones:
        eb = arm.edit_bones.new(b['name'])
        eb.head = Vector([v / 1000.0 for v in b['head']])
        eb.tail = Vector([v / 1000.0 for v in b['tail']])
        eb.roll = 0.0
        eb.use_deform = deform[b['name']]
        if b['parent']:
            eb.parent = arm.edit_bones[b['parent']]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return obj


def armature():
    obj = bpy.data.objects.get(ARMATURE)
    if obj is None:
        raise RuntimeError('标准骨架不存在：请先调用 new_fighter()')
    return obj


def set_weapon_tip(side, length):
    """把 weapon_<side>_tip 沿武器方向放到 length 米处（0.02–1.6）。"""
    if side not in ('L', 'R'):
        raise ValueError("side 必须是 'L' 或 'R'")
    if not 0.02 <= length <= 1.6:
        raise ValueError('武器长度必须在 0.02–1.6 m 之间')
    obj = armature()
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bones = obj.data.edit_bones
    weapon = bones['weapon_' + side]
    tip = bones['weapon_%s_tip' % side]
    d = (weapon.tail - weapon.head).normalized()
    tip.head = weapon.head + d * length
    tip.tail = tip.head + d * 0.04
    bpy.ops.object.mode_set(mode='OBJECT')
