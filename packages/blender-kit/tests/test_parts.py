import unittest

import bpy
import arena_kit as kit
from mathutils import Vector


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

    def test_smooth_flag(self):
        flat = kit.add_part('chest', 'sphere', (.1, .1, .1))
        soft = kit.add_part('chest', 'sphere', (.1, .1, .1), smooth=True)
        self.assertFalse(any(p.use_smooth for p in flat.data.polygons))
        self.assertTrue(all(p.use_smooth for p in soft.data.polygons))

    def _world_verts(self, obj):
        bpy.context.view_layer.update()
        return sorted((round(v.x, 4), round(v.y, 4), round(v.z, 4)) for v in (obj.matrix_world @ w.co for w in obj.data.vertices))

    def test_mirror_makes_reflected_twin_on_other_side(self):
        before = kit.STATE['parts']
        a, b = kit.add_part('upperArm_R', 'extrude', None, profile=[(0, 0), (.06, 0), (.04, .12)], depth=.03,
                            offset=(.02, -.03, -.05), rotation=(10, 20, 30), mirror=True)
        self.assertEqual(kit.STATE['parts'] - before, 2)
        self.assertEqual(b.parent_bone, 'upperArm_L')
        want = sorted((x, round(-y, 4) + 0.0, z) for x, y, z in self._world_verts(a))
        got = [(x, y + 0.0, z) for x, y, z in self._world_verts(b)]
        for p, q in zip(want, got):
            for i in range(3):
                self.assertAlmostEqual(p[i], q[i], places=3)

    def test_mirror_normals_point_outward(self):
        a, b = kit.add_part('thigh_L', 'box', (.1, .1, .2), mirror=True)
        for obj in (a, b):
            bpy.context.view_layer.update()
            c = sum((obj.matrix_world @ v.co for v in obj.data.vertices), Vector()) / len(obj.data.vertices)
            for poly in obj.data.polygons:
                n = obj.matrix_world.to_3x3() @ poly.normal
                ctr = obj.matrix_world @ poly.center
                self.assertGreater(n.dot(ctr - c), 0)

    def test_mirror_needs_sided_bone(self):
        with self.assertRaises(ValueError) as cm:
            kit.add_part('chest', 'box', (.1, .1, .1), mirror=True)
        self.assertIn('mirror', str(cm.exception))
