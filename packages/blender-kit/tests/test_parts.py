import unittest

import arena_kit as kit


class PartsTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_all_eight_shapes_build_meshes(self):
        shapes = [
            ('box', (0.2, 0.1, 0.3), {}),
            ('sphere', (0.1, 0.1, 0.1), {}),
            ('cylinder', (0.05, 0.2), {}),
            ('cone', (0.05, 0.2), {}),
            ('capsule', (0.05, 0.3), {}),
            ('torus', (0.1, 0.02), {}),
            ('lathe', None, {'profile': [(0.0, 0.0), (0.1, 0.05), (0.05, 0.2)]}),
            ('extrude', None, {'profile': [(0.0, 0.0), (0.2, 0.0), (0.1, 0.15)], 'depth': 0.02}),
        ]
        for shape, size, kw in shapes:
            part = kit.add_part('chest', shape, size, **kw)
            self.assertGreater(len(part.data.polygons), 0, shape)
        self.assertEqual(kit.STATE['parts'], 8)

    def test_part_is_parented_to_bone_at_head_plus_offset(self):
        part = kit.add_part('hand_R', 'box', (0.05, 0.05, 0.05), offset=(0.1, 0, 0))
        self.assertEqual(part.parent_type, 'BONE')
        self.assertEqual(part.parent_bone, 'hand_R')
        loc = part.matrix_world.translation
        self.assertAlmostEqual(loc.x, 0.1, places=4)
        self.assertAlmostEqual(loc.y, -0.18, places=4)
        self.assertAlmostEqual(loc.z, 0.86, places=4)

    def test_unknown_bone_shape_or_bad_profile_rejected(self):
        with self.assertRaises(ValueError):
            kit.add_part('tail', 'box', (1, 1, 1))
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'blob', (1, 1, 1))
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'lathe', None, profile=[(0.1, 0.0)])
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'box', (1, 1))

    def test_make_part_does_not_count(self):
        kit.make_part('chest', 'box', (0.1, 0.1, 0.1))
        self.assertEqual(kit.STATE['parts'], 0)

    def test_material_sets_principled_inputs(self):
        m = kit.material('glass', color=(0.2, 0.4, 0.6), alpha=0.5, metallic=0.3)
        bsdf = m.node_tree.nodes['Principled BSDF']
        self.assertAlmostEqual(bsdf.inputs['Alpha'].default_value, 0.5)
        self.assertAlmostEqual(bsdf.inputs['Metallic'].default_value, 0.3)
        self.assertAlmostEqual(bsdf.inputs['Base Color'].default_value[2], 0.6)
