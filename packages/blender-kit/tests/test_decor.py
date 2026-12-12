import unittest

import arena_kit as kit

HAIR = [(-0.05, 0.0, 1.70), (-0.12, 0.0, 1.55), (-0.15, 0.0, 1.40), (-0.16, 0.0, 1.25)]


class DecorTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')

    def test_adds_connected_chain_under_standard_bone(self):
        names = kit.add_decor_chain('hair_back', 'head', HAIR)
        self.assertEqual(names, ['decor_hair_back_1', 'decor_hair_back_2', 'decor_hair_back_3'])
        bones = self.obj.data.bones
        self.assertEqual(bones['decor_hair_back_1'].parent.name, 'head')
        self.assertEqual(bones['decor_hair_back_3'].parent.name, 'decor_hair_back_2')
        self.assertAlmostEqual(bones['decor_hair_back_3'].tail_local.z, 1.25, places=5)
        self.assertEqual(kit.decor_bones(), names)
        self.assertEqual(self.obj.pose.bones['decor_hair_back_1']['arena_stiffness'], 120.0)

    def test_rejects_bad_input(self):
        for args in [('Hair', 'head', HAIR), ('hair', 'decor_x', HAIR), ('hair', 'hand_L_tip', HAIR),
                     ('hair', 'head', HAIR[:1]), ('hair', 'head', [HAIR[0], HAIR[0]])]:
            with self.assertRaises(ValueError, msg=args):
                kit.add_decor_chain(*args)

    def test_duplicate_chain_and_budget(self):
        kit.add_decor_chain('a', 'head', HAIR)
        with self.assertRaises(ValueError):
            kit.add_decor_chain('a', 'head', HAIR)
        pts = [(0.0, 0.0, 1.0 - 0.01 * i) for i in range(94)]  # 93 节，已有 3 节 → 96
        kit.add_decor_chain('long', 'pelvis', pts)
        with self.assertRaises(ValueError):
            kit.add_decor_chain('more', 'pelvis', HAIR[:2])

    def test_standard_profile_has_no_decor(self):
        kit.reset()
        kit.new_fighter()
        with self.assertRaises(ValueError):
            kit.add_decor_chain('hair', 'head', HAIR)
