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


class ComposeTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def test_pose_from_merges_inside_a_bone(self):
        base = {'upperArm_R': {'pitch': 40, 'yaw': -10}, 'spine': {'pitch': 5}}
        out = kit.pose_from(base, upperArm_R={'pitch': 90}, foreArm_R=30, spine=None)
        self.assertEqual(out, {'upperArm_R': {'pitch': 90, 'yaw': -10}, 'foreArm_R': {'pitch': 30.0}})
        self.assertEqual(base, {'upperArm_R': {'pitch': 40, 'yaw': -10}, 'spine': {'pitch': 5}})

    def test_pose_from_rejects_bad_values(self):
        with self.assertRaises(ValueError):
            kit.pose_from({}, upperArm_R='90')
        with self.assertRaises(ValueError):
            kit.pose_from({}, upperArm_R=True)

    def test_bad_value_message_is_chinese_and_names_bone(self):
        with self.assertRaises(ValueError) as cm:
            kit.pose_from({}, upperArm_R='90')
        self.assertIn('upperArm_R', str(cm.exception))
        self.assertIn('骨骼', str(cm.exception))

    def test_prev_rejects_bad_values_early(self):
        with self.assertRaises(ValueError):
            kit.prev(head=[1, 2])

    def test_pose_with_still_replaces_whole_bone(self):
        out = kit.pose_with({'upperArm_R': {'pitch': 40, 'yaw': -10}}, upperArm_R={'pitch': 90})
        self.assertEqual(out, {'upperArm_R': {'pitch': 90}})

    def test_mirror_swaps_sides_and_negates_yaw_roll(self):
        p = {'upperArm_R': {'pitch': 90, 'yaw': 20, 'roll': 5}, 'spine': {'yaw': 10},
             'pelvis': {'loc': (0.1, 0.05, -0.1)}, 'hand_L_tip': {'pitch': 1}}
        self.assertEqual(kit.mirror_pose(p), {
            'upperArm_L': {'pitch': 90, 'yaw': -20, 'roll': -5}, 'spine': {'yaw': -10},
            'pelvis': {'loc': (0.1, -0.05, -0.1)}, 'hand_R_tip': {'pitch': 1}})

    def test_mirror_is_geometric(self):
        p = {'upperArm_R': {'pitch': 60, 'yaw': 25}, 'foreArm_R': {'pitch': 40}}
        kit.apply_pose(self.obj, p)
        bpy.context.view_layer.update()
        r = self.obj.pose.bones['hand_R_tip'].head.copy()
        kit.apply_pose(self.obj, kit.mirror_pose(p))
        bpy.context.view_layer.update()
        l = self.obj.pose.bones['hand_L_tip'].head
        self.assertAlmostEqual(l.x, r.x, places=4)
        self.assertAlmostEqual(l.y, -r.y, places=4)
        self.assertAlmostEqual(l.z, r.z, places=4)

    def _quat_at(self, action, bone, frame):
        dp = 'pose.bones["%s"].rotation_quaternion' % bone
        fcs = sorted((fc for fc in action.fcurves if fc.data_path == dp), key=lambda fc: fc.array_index)
        return [fc.evaluate(frame) for fc in fcs]

    def test_prev_inherits_previous_key(self):
        act = kit.make_action('p1', 20, [
            (1, {'upperArm_R': {'pitch': 90}}),
            (10, kit.prev(foreArm_R=45)),
            (20, kit.prev(upperArm_R=None)),
        ])
        bone = self.obj.data.bones['upperArm_R']
        want90 = list(kit.local_rotation(bone, 90))
        rest = list(kit.local_rotation(bone, 0))
        for a, b in zip(self._quat_at(act, 'upperArm_R', 10), want90):
            self.assertAlmostEqual(a, b, places=4)
        for a, b in zip(self._quat_at(act, 'upperArm_R', 20), rest):
            self.assertAlmostEqual(a, b, places=4)
        fore45 = list(kit.local_rotation(self.obj.data.bones['foreArm_R'], 45))
        for a, b in zip(self._quat_at(act, 'foreArm_R', 20), fore45):
            self.assertAlmostEqual(a, b, places=4)

    def test_prev_cannot_be_first_key(self):
        with self.assertRaises(ValueError):
            kit.make_action('p2', 10, [(5, {}), (1, kit.prev(head=10))])

    def test_prev_first_key_message_is_chinese(self):
        with self.assertRaises(ValueError) as cm:
            kit.make_action('p3', 10, [(1, kit.prev(head=10))])
        self.assertIn('kit.prev', str(cm.exception))
        self.assertIn('第一个关键帧', str(cm.exception))

    def test_prev_first_key_error_leaves_no_orphan_action(self):
        with self.assertRaises(ValueError) as cm:
            kit.make_action('p5', 10, [(1, kit.prev(head=10))])
        self.assertIn('p5', str(cm.exception))
        self.assertIsNone(bpy.data.actions.get('p5'))
        # 同名重试不会撞上「动作 p5 已存在」
        act = kit.make_action('p5', 10, [(1, {}), (10, kit.prev(head=10))])
        self.assertEqual(act.name, 'p5')

    def test_unhashable_ease_gives_chinese_error(self):
        for bad in ([1], {'a': 1}, 5):
            with self.assertRaises(ValueError) as cm:
                kit.make_action('p6', 10, [(1, {}), (10, {}, bad)])
            self.assertIn('未知缓动', str(cm.exception))
            self.assertIn('linear', str(cm.exception))

    def test_two_item_keys_unchanged(self):
        act = kit.make_action('p4', 10, [(1, {}), (10, {'upperArm_R': {'pitch': 90}})])
        pts = [fc for fc in act.fcurves if fc.data_path == 'pose.bones["upperArm_R"].rotation_quaternion']
        self.assertTrue(pts)
        for fc in pts:
            self.assertEqual([k.interpolation for k in fc.keyframe_points], ['BEZIER', 'BEZIER'])


class EaseTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def _fc(self, act):
        """upperArm_R 四元数里变化最大的那个分量（哪个分量会变取决于骨骼的静止朝向）。"""
        dp = 'pose.bones["upperArm_R"].rotation_quaternion'
        fcs = [fc for fc in act.fcurves if fc.data_path == dp]
        return max(fcs, key=lambda fc: abs(fc.evaluate(11) - fc.evaluate(1)))

    def _w(self, act, frame):
        return self._fc(act).evaluate(frame)

    def _kp(self, act, frame):
        return next(k for k in self._fc(act).keyframe_points if abs(k.co.x - frame) < 1e-6)

    def _act(self, name, ease):
        return kit.make_action(name, 21, [(1, {}, ease), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])

    def test_default_is_bezier_like_before(self):
        act = kit.make_action('e0', 21, [(1, {}), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])
        self.assertEqual(self._kp(act, 1).interpolation, 'BEZIER')
        act2 = self._act('e0b', None)
        self.assertEqual(self._kp(act2, 1).interpolation, 'BEZIER')

    def test_constant_holds_until_next_key(self):
        act = self._act('e1', 'constant')
        self.assertAlmostEqual(self._w(act, 10.9), self._w(act, 1), places=5)

    def test_linear_midpoint(self):
        act = self._act('e2', 'linear')
        self.assertAlmostEqual(self._w(act, 6), (self._w(act, 1) + self._w(act, 11)) / 2, places=4)

    def test_ease_in_slow_start_ease_out_and_snap_fast_start(self):
        a, b = self._act('e3', 'ease_in'), self._act('e4', 'ease_out')
        s = self._act('e5', 'snap')
        start, end = self._w(a, 1), self._w(a, 11)
        frac = lambda act: (self._w(act, 4) - start) / (end - start)
        self.assertLess(frac(a), 0.3 * 0.9)   # 线性在第 4 帧是 0.3
        self.assertGreater(frac(b), 0.3 * 1.1)
        self.assertGreater(frac(s), frac(b))

    def test_only_that_segment_changes(self):
        act = kit.make_action('e6', 21, [(1, {}, 'constant'), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])
        self.assertEqual(self._kp(act, 11).interpolation, 'BEZIER')

    def test_ease_works_with_prev(self):
        act = kit.make_action('e7', 21, [(1, {'upperArm_R': {'pitch': 30}}), (11, kit.prev(upperArm_R=90), 'constant'), (21, {})])
        self.assertEqual(self._kp(act, 11).interpolation, 'CONSTANT')

    def test_unknown_ease_rejected(self):
        with self.assertRaises(ValueError) as cm:
            kit.make_action('e8', 10, [(1, {}, 'bounce'), (10, {})])
        self.assertIn('未知缓动', str(cm.exception))
        self.assertIn('ease_in', str(cm.exception))
        with self.assertRaises(ValueError):
            kit.make_action('e9', 10, [(1, {}, 'linear', 'extra'), (10, {})])
