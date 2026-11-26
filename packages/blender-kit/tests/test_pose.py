import unittest

import bpy
import arena_kit as kit


class PoseTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def head_of(self, name):
        bpy.context.view_layer.update()
        return self.obj.pose.bones[name].head

    def test_pitch_swings_arm_forward(self):
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}})
        t = self.head_of('hand_R_tip')
        self.assertAlmostEqual(t.x, 0.68, places=3)
        self.assertAlmostEqual(t.y, -0.18, places=3)
        self.assertAlmostEqual(t.z, 1.42, places=3)

    def test_pitch_leans_spine_forward(self):
        kit.apply_pose(self.obj, {'spine': {'pitch': 90}})
        self.assertGreater(self.head_of('head_tip').x, 0.5)

    def test_child_pitch_is_relative_to_parent(self):
        # 上臂前举 90°，前臂再折 90°：前臂竖直向上，指尖在肘部正上方 0.38 m
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}, 'foreArm_R': {'pitch': 90}})
        t = self.head_of('hand_R_tip')
        self.assertAlmostEqual(t.x, 0.30, places=3)
        self.assertAlmostEqual(t.z, 1.80, places=3)

    def test_loc_moves_pelvis_in_armature_axes(self):
        kit.apply_pose(self.obj, {'pelvis': {'loc': (0.0, 0.0, -0.3)}})
        self.assertAlmostEqual(self.head_of('pelvis').z, 0.65, places=3)

    def test_unmentioned_bones_return_to_rest(self):
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}})
        kit.apply_pose(self.obj, {})
        self.assertAlmostEqual(self.head_of('hand_R_tip').x, 0.0, places=4)

    def test_unknown_bone_or_key_rejected(self):
        with self.assertRaises(ValueError):
            kit.apply_pose(self.obj, {'tail': {'pitch': 10}})
        with self.assertRaises(ValueError):
            kit.apply_pose(self.obj, {'head': {'tilt': 10}})

    def test_make_action_records_range_markers_and_track(self):
        act = kit.make_action('move_5L', 30, [(1, {}), (12, {'upperArm_R': {'pitch': 90}}), (30, {})], active=(12, 14))
        self.assertEqual(tuple(act.frame_range), (1.0, 30.0))
        self.assertEqual({m.name: m.frame for m in act.pose_markers}, {'active_start': 12, 'active_end': 14})
        self.assertIsNone(self.obj.animation_data.action)
        self.assertIn('move_5L', [t.name for t in self.obj.animation_data.nla_tracks])
        self.assertFalse(self.obj.animation_data.use_nla)

    def test_make_action_validates_input(self):
        with self.assertRaises(ValueError):
            kit.make_action('bad1', 10, [(1, {})], active=(9, 12))
        with self.assertRaises(ValueError):
            kit.make_action('bad2', 10, [(11, {})])
        kit.make_action('dup', 10, [(1, {})])
        with self.assertRaises(ValueError):
            kit.make_action('dup', 10, [(1, {})])


class BoneLockTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def test_only_pelvis_may_translate(self):
        kit.apply_pose(self.obj, {'pelvis': {'loc': (0.0, 0.0, -0.2)}})
        with self.assertRaises(ValueError):
            kit.apply_pose(self.obj, {'hand_R': {'loc': (0.6, 0.0, 0.0)}})
