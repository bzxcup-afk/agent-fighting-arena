import unittest

import bpy
import arena_kit as kit


class LocomotionTest(unittest.TestCase):
    def setUp(self):
        kit.reset()

    def test_profile_and_derived_cycles(self):
        kit.new_fighter()
        style = kit.stance_profile(width=.36, crouch=.06, lean=5, guard='medium',
                                   lead='R', bounce=.02, tempo=1.25)
        idle = kit.idle_keys(style)
        walk = kit.walk_keys(style, forward=True)
        block = kit.block_keys(style, crouch=True)
        self.assertEqual(idle[0][0], 1)
        self.assertEqual(idle[-1][0], 48)
        self.assertEqual(walk[-1][0], 24)
        self.assertEqual(block[0][1]['pelvis']['loc'][2], -.24)
        self.assertNotEqual(walk[0][1]['thigh_L']['pitch'], walk[1][1]['thigh_L']['pitch'])

    def test_takeoff_air_and_landing_keep_input_immutable(self):
        base = {'pelvis': {'loc': (0, 0, -.04)},
                'thigh_L': {'pitch': 20}, 'shin_L': {'pitch': -30},
                'thigh_R': {'pitch': -10}, 'shin_R': {'pitch': -15}}
        crouch = kit.takeoff_crouch(base)
        tuck = kit.air_tuck(base, .5)
        land = kit.landing_absorb(base)
        self.assertEqual(base['pelvis']['loc'], (0, 0, -.04))
        self.assertLess(crouch['pelvis']['loc'][2], base['pelvis']['loc'][2])
        self.assertAlmostEqual(tuck['thigh_L']['pitch'], 50)
        self.assertLess(land['shin_L']['pitch'], base['shin_L']['pitch'])
        if 'toe_L' in kit.BONE_NAMES:
            self.assertEqual(land['toe_L']['pitch'], 0)

    def test_jump_apex_is_zero_based(self):
        kit.new_fighter()
        keys = kit.jump_keys({}, 30)
        self.assertEqual([k[0] for k in keys], [1, 3, 4, 16, 30])
        self.assertEqual('toe_L' in keys[2][1], 'toe_L' in kit.BONE_NAMES)
        custom = kit.jump_keys({}, 20, apex=4)
        self.assertEqual(custom[3][0], 5)
        self.assertEqual([k[0] for k in kit.landing_keys({})], [1, 2, 3])

    def test_walk_lock_and_root_delta(self):
        self.assertEqual(kit.walk_lock_spans(30), {'L': (1, 15), 'R': (16, 30)})
        self.assertEqual(kit.walk_lock_spans(30, first='R'), {'R': (1, 15), 'L': (16, 30)})
        self.assertAlmostEqual(kit.walk_root_delta(15), .6)
        self.assertAlmostEqual(kit.walk_root_delta(15, forward=False), -.6)

    def test_limits_rejected(self):
        with self.assertRaises(ValueError):
            kit.stance_profile(guard='strange')
        with self.assertRaises(ValueError):
            kit.jump_keys({}, 30, apex=30)
        with self.assertRaises(ValueError):
            kit.toe_push({}, 'L', heel=41)

    def test_v2_heel_keeps_toe_pivot_when_available(self):
        obj = kit.new_fighter()
        if 'toe_L' not in obj.pose.bones:
            self.skipTest('仅在 ARENA_SKELETON=arena-humanoid-2 下验证前掌')
        target = (.18, .02)
        p = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, l=target, heel=25)
        self.assertEqual(p['toe_L']['pitch'], 25)
        kit.apply_pose(obj, p)
        bpy.context.view_layer.update()
        self.assertAlmostEqual(obj.pose.bones['toe_L'].head.x, target[0], delta=.003)
        self.assertAlmostEqual(obj.pose.bones['toe_L'].head.z, target[1], delta=.003)

