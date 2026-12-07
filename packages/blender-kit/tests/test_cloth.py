import unittest

import bpy
import arena_kit as kit


def weights(obj, vi):
    return {obj.vertex_groups[g.group].name: g.weight for g in obj.data.vertices[vi].groups if g.weight > 0}


class SleeveTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_sleeve_is_skinned_tube_with_uv(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        self.assertEqual(s.parent, kit.armature())
        self.assertEqual(s.parent_type, 'OBJECT')
        mods = [m for m in s.modifiers if m.type == 'ARMATURE']
        self.assertEqual(len(mods), 1)
        self.assertEqual(mods[0].object, kit.armature())
        self.assertEqual(len(s.data.vertices), 12 * (2 * 6 + 1))
        self.assertIn('UVMap', s.data.uv_layers)
        self.assertTrue(all(p.use_smooth for p in s.data.polygons))
        self.assertEqual(kit.STATE['parts'], 1)

    def test_sleeve_weights_sum_to_one_and_blend_at_elbow(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6, blend=0.2)
        for v in s.data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1.0, places=5)
        top = weights(s, 0)
        self.assertEqual(top, {'upperArm_L': 1.0})
        elbow = weights(s, 12 * 6)  # 第 6 环正好在肘部
        self.assertAlmostEqual(elbow['upperArm_L'], 0.5, places=5)
        self.assertAlmostEqual(elbow['foreArm_L'], 0.5, places=5)
        end = weights(s, len(s.data.vertices) - 1)
        self.assertEqual(end, {'foreArm_L': 1.0})

    def test_sleeve_follows_bone_positions_and_radii(self):
        arm = kit.armature()
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        shoulder = arm.matrix_world @ arm.data.bones['upperArm_L'].head_local
        ring0 = [s.matrix_world @ s.data.vertices[k].co for k in range(12)]
        center = sum(ring0, ring0[0] * 0) / 12
        self.assertLess((center - shoulder).length, 1e-4)
        self.assertAlmostEqual((ring0[0] - center).length, 0.07, places=4)

    def test_sleeve_rejects_bad_chains(self):
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L', 'shin_L'], [0.1, 0.1, 0.1])
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.1, 0.1])
        with self.assertRaises(ValueError):
            kit.add_sleeve(['wing_L'], [0.1, 0.1])  # 没启用翅膀，骨架里没有这根骨
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L'], [0.1, -0.1])


class SkirtTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_skirt_weights(self):
        s = kit.add_skirt(0.18, 0.3, 0.5, segments=24, rings=8, follow=0.8)
        self.assertEqual(len(s.data.vertices), 24 * 9)
        for v in s.data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1.0, places=5)
        self.assertEqual(weights(s, 0), {'pelvis': 1.0})
        bottom_left = weights(s, 8 * 24 + 6)  # 最底一环，方位角 90°（正左）
        self.assertAlmostEqual(bottom_left['pelvis'], 0.2, places=5)
        self.assertAlmostEqual(bottom_left['thigh_L'], 0.8, places=5)
        self.assertNotIn('thigh_R', bottom_left)
        self.assertEqual(kit.STATE['parts'], 1)

    def test_skirt_normals_face_outward(self):
        s = kit.add_skirt(0.18, 0.3, 0.5)
        center = kit.armature().data.bones['pelvis'].head_local
        for face in s.data.polygons:
            radial = face.center - center
            radial.z = 0
            self.assertGreater(face.normal.dot(radial), 0)

    def test_skirt_hangs_from_pelvis(self):
        arm = kit.armature()
        pz = (arm.matrix_world @ arm.data.bones['pelvis'].head_local).z
        s = kit.add_skirt(0.18, 0.3, 0.5)
        zs = [(s.matrix_world @ v.co).z for v in s.data.vertices]
        self.assertAlmostEqual(max(zs), pz, places=4)
        self.assertAlmostEqual(min(zs), pz - 0.5, places=4)


class ScaledBodyTest(unittest.TestCase):
    def test_sleeve_tracks_scaled_skeleton(self):
        kit.reset()
        kit.new_fighter({'height': 1100, 'arm': 1100, 'leg': 1000, 'wings': False, 'tail': False})
        arm = kit.armature()
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        wrist = arm.matrix_world @ arm.data.bones['foreArm_L'].tail_local
        last = [s.matrix_world @ s.data.vertices[-1 - k].co for k in range(12)]
        center = sum(last, last[0] * 0) / 12
        self.assertLess((center - wrist).length, 1e-4)
