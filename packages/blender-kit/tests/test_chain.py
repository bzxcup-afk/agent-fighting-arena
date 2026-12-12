import unittest

import bpy
import arena_kit as kit


class PowerChainTest(unittest.TestCase):
    def test_compression_and_reverse(self):
        chain = ('pelvis', 'spine', 'chest')
        end = kit.pose_from({}, pelvis=10, spine=20, chest=30, head=5)
        with self.assertWarns(UserWarning):
            keys = kit.power_chain({}, end, chain, arrive=4, lag=3)
        self.assertEqual([f for f, _, _ in keys], [1, 2, 3, 4])
        self.assertEqual(keys[1][1]['pelvis']['pitch'], 10)
        self.assertLess(keys[1][1]['chest']['pitch'], 30)
        self.assertEqual(keys[-1][1], end)
        with self.assertWarns(UserWarning):
            keys = kit.power_chain({}, end, chain, arrive=2)
        self.assertEqual([f for f, _, _ in keys], [1, 2])
        self.assertEqual(keys[-1][1], end)
        with self.assertRaises(ValueError):
            kit.power_chain({}, end, chain, arrive=4, active=3)
        reverse = kit.power_chain(end, {}, chain, arrive=4, active=3, reverse=True)
        self.assertEqual(reverse[1][1]['chest']['pitch'], 0)
        self.assertEqual(reverse[-1][1], {})

    def test_invalid_joints(self):
        for over in [dict(clavicle_L=16), dict(clavicle_R={'roll': .1}),
                     dict(toe_L=-11), dict(toe_R={'yaw': 1})]:
            with self.assertRaises(ValueError):
                kit.pose_from({}, **over)

    @unittest.skipUnless('clavicle_R' in kit.BONE_NAMES, 'requires v2')
    def test_mirrored_shoulder_axes(self):
        for rest in ('arms-down', 'a-pose'):
            kit.reset()
            obj = kit.new_fighter(rest_pose=rest, profile='showcase')
            for side, sign in [('L', -1), ('R', 1)]:
                bone = obj.pose.bones['upperArm_' + side]
                for spec, axis in [({'pitch': 12}, 2), ({'yaw': 12 * sign}, 0)]:
                    kit.apply_pose(obj, {'clavicle_' + side: spec})
                    bpy.context.view_layer.update()
                    self.assertGreater(bone.head[axis] - bone.bone.head_local[axis], .028)
