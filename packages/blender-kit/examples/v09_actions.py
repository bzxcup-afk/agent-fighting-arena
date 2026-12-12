"""v0.9 动作示范：直拳、回旋踢、突进重击。

在 Blender 4.5 中运行：
    blender -b --factory-startup --python packages/blender-kit/examples/v09_actions.py
    blender -b --factory-startup --python packages/blender-kit/examples/v09_actions.py -- <输出目录>

第二种写法会导出 fighter.glb 和 anim.json。示范角色只使用默认人偶，
不会写入 fighters/ 或任何正式参赛角色目录。
"""

import os
import sys

import bpy
from mathutils import Vector

KIT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if KIT_DIR not in sys.path:
    sys.path.insert(0, KIT_DIR)
import arena_kit as kit


def _ensure_scene():
    kit.reset()
    kit.new_fighter()
    kit.use_default_body()


def _punch(stance):
    wind = kit.anticipation(stance, distance=.045, crouch=.025, twist=-18, lean=-4)
    wind = kit.pose_from(wind, upperArm_R={'pitch': 28, 'yaw': -16}, foreArm_R=118)
    strike = kit.weight_shift(stance, 'L', .035)
    strike = kit.torso_twist(strike, 22, lean=5)
    strike = kit.pose_from(strike, upperArm_R={'pitch': 84, 'yaw': 8}, foreArm_R=8,
                           hand_R={'pitch': -35})
    follow = kit.follow_through(strike, 'R', 10, lean=2)
    recover = kit.recover_pose(follow, stance, .35)
    return kit.make_action('demo_straight_punch', 30, [
        (1, stance, 'ease_in'),
        (6, wind, 'ease_in'),
        (10, strike, 'snap'),
        (12, strike, 'constant'),
        (16, follow, 'ease_out'),
        (22, recover, 'ease_out'),
        (30, stance, 'ease_out'),
    ], active=(10, 12), lock={'L': (1, 30), 'R': (1, 30)})


def _roundhouse(stance):
    chamber = kit.weight_shift(stance, 'L', .06, lift=-.015)
    chamber = kit.pose_from(chamber, thigh_R={'pitch': 68, 'yaw': -18, 'roll': -26},
                            shin_R=-118, foot_R=-35, foot_L={'yaw': 24})
    pivot = kit.foot_pivot(chamber, 'L', 34)
    pivot = kit.torso_twist(pivot, -10, lean=-4)
    strike = kit.pose_from(pivot, pelvis={'yaw': 48}, chest={'yaw': -12},
                           thigh_R={'pitch': 86, 'yaw': -48, 'roll': -38},
                           shin_R=-18, foot_R=-42)
    follow = kit.follow_through(strike, 'R', 14, lean=-3)
    recover = kit.recover_pose(follow, stance, .4)
    return kit.make_action('demo_roundhouse_kick', 46, [
        (1, stance),
        (7, chamber, 'ease_in'),
        (13, pivot, 'snap'),
        (18, strike, 'linear'),
        (21, strike, 'constant'),
        (27, follow, 'ease_out'),
        (36, recover, 'ease_out'),
        (46, stance, 'ease_out'),
    ], active=(18, 21), lock={'L': (1, 46)})


def _rush_heavy(stance):
    wind = kit.anticipation(stance, distance=.065, crouch=.06, twist=-24, lean=-8)
    wind = kit.weight_shift(wind, 'R', .045)
    drive = kit.pose_from(wind, pelvis={'loc': (-.01, -.045, -.09)},
                          spine={'pitch': 3}, chest={'pitch': 3},
                          upperArm_R={'pitch': 42, 'yaw': -8}, foreArm_R=105)
    impact = kit.weight_shift(stance, 'L', .02, lift=-.015)
    impact = kit.torso_twist(impact, 28, lean=8)
    impact = kit.pose_from(impact, pelvis={'loc': (.12, .02, -.015)},
                           upperArm_R={'pitch': 92, 'yaw': 12}, foreArm_R=0,
                           hand_R={'pitch': -45}, upperArm_L={'pitch': 22}, foreArm_L=108)
    follow = kit.follow_through(impact, 'R', 15, lean=3)
    recover = kit.recover_pose(follow, stance, .3)
    return kit.make_action('demo_rush_heavy', 38, [
        (1, stance),
        (5, wind, 'ease_in'),
        (10, drive, 'snap'),
        (14, impact, 'linear'),
        (16, impact, 'constant'),
        (21, follow, 'ease_out'),
        (29, recover, 'ease_out'),
        (38, stance, 'ease_out'),
    ], active=(14, 16), lock={'L': (1, 38)})


def build_v09_actions(reset_scene=True):
    """构建三个动作并逐个做导出前检查，返回动作字典。"""
    if reset_scene:
        _ensure_scene()
    elif bpy.data.objects.get('Armature') is None:
        kit.new_fighter()
    stance = kit.STANCE
    actions = {
        'demo_straight_punch': _punch(stance),
        'demo_roundhouse_kick': _roundhouse(stance),
        'demo_rush_heavy': _rush_heavy(stance),
    }
    expected = {
        'demo_straight_punch': ((10, 12), None, {'L': (1, 30)}),
        # 回旋踢在第 14 帧开始转髋，支撑脚的锁地检查到第 13 帧为止。
        'demo_roundhouse_kick': ((18, 21), None, {'L': (1, 13)}),
        'demo_rush_heavy': ((14, 16), None, {'L': (1, 38)}),
    }
    for name, action in actions.items():
        active, spawn, support = expected[name]
        kit.assert_action(action, active=active, spawn=spawn)
        kit.assert_action_motion(kit.armature(), action,
                                 support_spans=support, foot_tolerance=.02, loop=True)
    return actions


def export_v09_actions(out_dir):
    """构建示范动作并导出到明确指定的临时目录。"""
    build_v09_actions(reset_scene=True)
    return kit.export(os.fspath(out_dir))


def render_v09_action_frames(out_dir):
    """在临时目录渲染三张有效帧截图，便于动作审核。"""
    out_dir = os.fspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    actions = build_v09_actions(reset_scene=True)
    obj = kit.armature()
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new('v09_review_world')
    scene.world.color = (0.025, 0.035, 0.06)

    camera_data = bpy.data.cameras.new('v09_review_camera')
    camera = bpy.data.objects.new('v09_review_camera', camera_data)
    scene.collection.objects.link(camera)
    camera.location = (2.25, -6.5, 1.65)
    target = (0.0, 0.0, 1.0)
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera_data.lens = 58
    scene.camera = camera

    ground_data = bpy.data.meshes.new('v09_review_ground_mesh')
    ground_data.from_pydata([(-8, -4, 0), (8, -4, 0), (8, 4, 0), (-8, 4, 0)], [], [(0, 1, 2, 3)])
    ground = bpy.data.objects.new('v09_review_ground', ground_data)
    scene.collection.objects.link(ground)
    ground.data.materials.append(kit.material('v09_review_ground_material', color=(0.07, 0.09, 0.14), roughness=.9))

    light_data = bpy.data.lights.new('v09_review_key', 'AREA')
    light_data.energy = 800
    light_data.shape = 'DISK'
    light_data.size = 4
    light = bpy.data.objects.new('v09_review_key', light_data)
    scene.collection.objects.link(light)
    light.location = (2.5, -3.0, 4.5)
    light.rotation_euler = (Vector((0, 0, 1)) - light.location).to_track_quat('-Z', 'Y').to_euler()

    old_action = obj.animation_data.action if obj.animation_data else None
    old_nla = obj.animation_data.use_nla if obj.animation_data else False
    old_frame = scene.frame_current
    active_frames = {'demo_straight_punch': 11, 'demo_roundhouse_kick': 19, 'demo_rush_heavy': 15}
    try:
        obj.animation_data.use_nla = False
        for name, frame in active_frames.items():
            obj.animation_data.action = actions[name]
            scene.frame_set(frame)
            scene.render.filepath = os.path.join(out_dir, name + '.png')
            bpy.ops.render.render(write_still=True)
    finally:
        obj.animation_data.action = old_action
        obj.animation_data.use_nla = old_nla
        scene.frame_set(old_frame)
    return {name: os.path.join(out_dir, name + '.png') for name in active_frames}


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) > 2 or (args and len(args) == 2 and args[0] != '--shots'):
        raise SystemExit('用法：blender ... v09_actions.py [-- --shots <截图目录>]')
    if args and args[0] == '--shots':
        paths = render_v09_action_frames(args[1])
        print('V09_ACTIONS_SHOTS_OK %s' % paths)
    elif args:
        meta = export_v09_actions(args[0])
        print('V09_ACTIONS_EXPORT_OK %s' % meta['actions'].keys())
    else:
        build_v09_actions()
        print('V09_ACTIONS_BUILD_OK')
