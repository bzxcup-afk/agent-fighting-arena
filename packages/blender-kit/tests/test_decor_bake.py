import unittest

import bpy
from mathutils import Quaternion
import arena_kit as kit

HAIR = [(-0.05, 0.0, 1.70), (-0.12, 0.0, 1.55), (-0.15, 0.0, 1.40), (-0.16, 0.0, 1.25)]
STILL = [(1, {}), (40, {})]
MOVE = [(1, {}), (10, {'pelvis': {'loc': (0.25, 0.0, 0.0)}}, 'linear'), (40, {'pelvis': {'loc': (0.25, 0.0, 0.0)}})]


def setup(actions):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
    kit.add_decor_chain('hair', 'head', HAIR)
    for name, length, keys in actions:
        kit.make_action(name, length, keys)
    return obj


def sample(obj, act, frame, bone='decor_hair_3'):
    obj.animation_data.action = bpy.data.actions[act]
    bpy.context.scene.frame_set(frame)
    pb = obj.pose.bones[bone]
    q, tail = pb.rotation_quaternion.copy(), pb.tail.copy()
    obj.animation_data.action = None
    return q, tail


class DecorBakeTest(unittest.TestCase):
    def test_still_action_stays_at_rest(self):
        obj = setup([('still', 40, STILL)])
        self.assertEqual(kit.bake_decor_physics(), 1)
        for f in (1, 20, 40):
            q, _ = sample(obj, 'still', f)
            self.assertLess(q.rotation_difference(Quaternion()).angle, 1e-4)

    def test_tip_lags_behind_motion(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        _, tip = sample(obj, 'move', 8)
        obj.animation_data.action = bpy.data.actions['move']
        bpy.context.scene.frame_set(8)
        shift = obj.pose.bones['pelvis'].head.x - obj.data.bones['pelvis'].head_local.x
        obj.animation_data.action = None
        self.assertLess(tip.x, HAIR[-1][0] + shift - 0.005)  # 向前移动时发梢落在后面

    def test_deterministic(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        a = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        b = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        self.assertEqual(a, b)

    def test_loop_seam(self):
        sway = [(1, {'chest': {'yaw': -20}}), (16, {'chest': {'yaw': 20}}), (31, {'chest': {'yaw': -20}})]
        obj = setup([('idle', 31, sway)])
        kit.bake_decor_physics()
        q1, _ = sample(obj, 'idle', 1)
        q2, _ = sample(obj, 'idle', 31)
        self.assertLess(q1.rotation_difference(q2).angle, 0.05)  # 循环动作首尾接得上（约 3°）

    def test_export_bakes_automatically(self):
        setup([('move', 40, MOVE)])
        import tempfile
        kit.export(tempfile.mkdtemp())
        fcs = [fc.data_path for fc in kit.pose._fcurves(bpy.data.actions['move'])]
        self.assertTrue(any('decor_hair_3' in p and 'rotation_quaternion' in p for p in fcs))
