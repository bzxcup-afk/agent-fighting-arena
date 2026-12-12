import unittest

import bpy
import arena_kit as kit

POSES = [
    {},
    {'upperArm_R': {'pitch': 90}},
    {'upperArm_L': {'pitch': 45, 'yaw': 20, 'roll': 30}, 'foreArm_L': {'pitch': 70}},
    {'chest': {'yaw': 30}, 'upperArm_R': {'pitch': -20, 'yaw': -15}, 'foreArm_R': {'roll': 40}, 'hand_R': {'pitch': -30}},
    {'pelvis': {'loc': (0.1, 0.0, -0.2), 'pitch': 10}, 'upperArm_L': {'pitch': 120, 'roll': -25}, 'hand_L': {'yaw': 35}},
]
PROBES = ('foreArm_L', 'hand_L', 'hand_L_tip', 'weapon_L_tip', 'foreArm_R', 'hand_R', 'hand_R_tip', 'weapon_R_tip')


def world(rest_pose, pose):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose=rest_pose, profile='showcase')
    kit.apply_pose(obj, pose)
    bpy.context.view_layer.update()
    return {n: (obj.pose.bones[n].head.copy(), obj.pose.bones[n].tail.copy()) for n in PROBES}


class APoseTest(unittest.TestCase):
    def test_same_keys_same_world_positions(self):
        # A-Pose 的整数骨位有 ≤1 mm 的截断误差，容差 2 mm
        for p in POSES:
            a, b = world('arms-down', p), world('a-pose', p)
            for n in PROBES:
                for i in (0, 1):
                    self.assertLess((a[n][i] - b[n][i]).length, 0.002, (p, n, i))

    def test_actions_keep_compensation(self):
        kit.reset()
        obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        kit.make_action('poke', 10, [(1, {}), (10, {'upperArm_R': {'pitch': 90}})])
        obj.animation_data.action = bpy.data.actions['poke']
        bpy.context.scene.frame_set(1)
        self.assertAlmostEqual(obj.pose.bones['hand_R'].head.y, -0.18, places=2)  # 第 1 帧手臂垂下，不是外展
        bpy.context.scene.frame_set(10)
        self.assertGreater(obj.pose.bones['hand_R_tip'].head.x, 0.6)
        obj.animation_data.action = None
