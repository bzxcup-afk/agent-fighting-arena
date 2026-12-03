import unittest

import bpy
import arena_kit as kit


class LegsTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def head(self, name):
        bpy.context.view_layer.update()
        return self.obj.pose.bones[name].head

    def test_ankles_land_on_targets(self):
        p = kit.legs({'pelvis': {'loc': (.05, 0, -.10)}}, r=(-.26, .10), l=(.24, .10))
        kit.apply_pose(self.obj, p)
        self.assertAlmostEqual(self.head('foot_R').x, -.26, places=3)
        self.assertAlmostEqual(self.head('foot_R').z, .10, places=3)
        self.assertAlmostEqual(self.head('foot_L').x, .24, places=3)
        self.assertAlmostEqual(self.head('foot_L').z, .10, places=3)

    def test_pelvis_tilt_is_compensated(self):
        p = kit.legs({'pelvis': {'loc': (0, 0, -.12), 'pitch': 20}}, r=(-.2, .10), l=(.2, .10))
        kit.apply_pose(self.obj, p)
        self.assertAlmostEqual(self.head('foot_R').x, -.2, places=3)
        self.assertAlmostEqual(self.head('foot_L').z, .10, places=3)

    def test_foot_stays_flat(self):
        kit.apply_pose(self.obj, {})
        rest = self.obj.pose.bones['foot_L'].tail.z - self.head('foot_L').z
        kit.apply_pose(self.obj, kit.legs({'pelvis': {'loc': (0, 0, -.2), 'pitch': 15}}, l=(.3, .10)))
        bpy.context.view_layer.update()
        now = self.obj.pose.bones['foot_L'].tail.z - self.obj.pose.bones['foot_L'].head.z
        self.assertAlmostEqual(now, rest, places=3)

    def test_scaled_legs(self):
        kit.reset()
        self.obj = kit.new_fighter({'height': 1000, 'arm': 1000, 'leg': 1150, 'wings': False, 'tail': False})
        kit.apply_pose(self.obj, kit.legs({'pelvis': {'loc': (0, 0, -.1)}}, r=(-.3, .10)))
        self.assertAlmostEqual(self.head('foot_R').x, -.3, places=3)
        self.assertAlmostEqual(self.head('foot_R').z, .10, places=3)

    def test_unreachable_target_straightens_without_nan(self):
        p = kit.legs({}, r=(0, -2.0))
        for n in ('thigh_R', 'shin_R', 'foot_R'):
            v = p[n]['pitch']
            self.assertEqual(v, v)  # 不是 NaN
        self.assertAlmostEqual(p['shin_R']['pitch'], 0.0, places=1)

    def test_input_not_mutated_and_other_bones_kept(self):
        base = {'pelvis': {'loc': (0, 0, -.1)}, 'chest': {'yaw': 10}}
        p = kit.legs(base, l=(.2, .10))
        self.assertNotIn('thigh_L', base)
        self.assertEqual(p['chest'], {'yaw': 10})
        self.assertNotIn('thigh_R', p)

    def test_bad_target_rejected_in_chinese(self):
        with self.assertRaises(ValueError) as cm:
            kit.legs({}, r=(.1,))
        self.assertIn('kit.legs', str(cm.exception))

    def _foot_track(self, act, side, frames):
        self.obj.animation_data.action = act
        out = []
        for f in frames:
            bpy.context.scene.frame_set(f)
            out.append(self.obj.pose.bones['foot_' + side].head.copy())
        self.obj.animation_data.action = None
        return out

    def test_lock_keeps_ankle_planted_while_pelvis_travels(self):
        a = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, r=(-.25, .10), l=(.25, .10))
        b = kit.pose_from(a, pelvis={'loc': (.2, 0, -.15)})  # 腿的角度不重解：不锁的话左脚会跟着骨盆走 0.2 m
        act = kit.make_action('m_lock', 20, [(1, a), (20, b)], lock={'L': (1, 20)})
        track = self._foot_track(act, 'L', range(1, 21))
        for p in track:
            self.assertAlmostEqual(p.x, track[0].x, delta=.002)
            self.assertAlmostEqual(p.z, track[0].z, delta=.002)
        self.assertEqual(act.pose_markers['lock_L_start'].frame, 1)
        self.assertEqual(act.pose_markers['lock_L_end'].frame, 20)

    def test_lock_holds_with_eased_pelvis(self):
        a = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, r=(-.25, .10), l=(.25, .10))
        b = kit.pose_from(a, pelvis={'loc': (.2, 0, -.15)})
        c = kit.pose_from(a, pelvis={'loc': (.1, 0, -.10)})
        act = kit.make_action('m_lock_ease', 30, [(1, a, 'ease_out'), (12, b, 'snap'), (30, c)], lock={'L': (1, 30)})
        track = self._foot_track(act, 'L', range(1, 31))
        for p in track:  # 锁地按缓动后的骨盆曲线解，不是按默认 Bezier
            self.assertAlmostEqual(p.x, track[0].x, delta=.002)
            self.assertAlmostEqual(p.z, track[0].z, delta=.002)

    def test_without_lock_foot_moves(self):
        a = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, r=(-.25, .10), l=(.25, .10))
        b = kit.pose_from(a, pelvis={'loc': (.2, 0, -.15)})
        act = kit.make_action('m_free', 20, [(1, a), (20, b)])
        track = self._foot_track(act, 'L', (1, 20))
        self.assertGreater(abs(track[1].x - track[0].x), .1)

    def test_bad_lock_rejected_before_action_created(self):
        for bad in ({'X': (1, 5)}, {'L': (5, 3)}, {'L': (0, 5)}, {'L': (1, 99)}, {'L': 5}):
            with self.assertRaises(ValueError) as cm:
                kit.make_action('m_bad', 20, [(1, {}), (20, {})], lock=bad)
            self.assertIn('锁地', str(cm.exception))
            self.assertIsNone(bpy.data.actions.get('m_bad'))
