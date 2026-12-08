import unittest

import bpy

import arena_kit as kit


def tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


class ApplyModifiersTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_subsurf_and_bevel_are_applied(self):
        part = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        before = tris(part)
        part.modifiers.new('bev', 'BEVEL').width = 0.01
        part.modifiers.new('sub', 'SUBSURF').levels = 1
        count = kit.apply_modifiers(part)
        self.assertEqual(len(part.modifiers), 0)
        self.assertEqual(count, tris(part))
        self.assertGreater(count, before)

    def test_skinned_sleeve_keeps_rest_geometry_armature_and_weights(self):
        bones = ['upperArm_L', 'foreArm_L']
        radii = [0.07, 0.06, 0.05]
        rest = kit.add_sleeve(bones, radii)
        posed = kit.add_sleeve(bones, radii)
        for sleeve in (rest, posed):
            sleeve.modifiers.new('sub', 'SUBSURF').levels = 1
        kit.apply_modifiers(rest)
        arm = kit.armature()
        kit.make_action('pose', 10, [(1, {'foreArm_L': {'pitch': 90}})])
        arm.animation_data.action = bpy.data.actions['pose']
        bpy.context.scene.frame_set(1)
        bpy.context.view_layer.update()
        self.assertGreater(arm.pose.bones['foreArm_L'].rotation_quaternion.angle, 1)

        kit.apply_modifiers(posed)
        self.assertEqual([m.type for m in posed.modifiers], ['ARMATURE'])
        self.assertEqual(arm.data.pose_position, 'POSE')
        self.assertEqual(len(rest.data.vertices), len(posed.data.vertices))
        for expected, actual in zip(rest.data.vertices, posed.data.vertices):
            self.assertLess((expected.co - actual.co).length, 1e-6)
            self.assertAlmostEqual(sum(g.weight for g in actual.groups), 1.0, places=4)

    def test_rejects_unknown_type_and_deep_subsurf_without_changes(self):
        part = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        before = tris(part)
        part.modifiers.new('sub', 'SUBSURF').levels = 1
        part.modifiers.new('rem', 'REMESH')
        with self.assertRaisesRegex(ValueError, 'REMESH'):
            kit.apply_modifiers(part)
        self.assertEqual([m.type for m in part.modifiers], ['SUBSURF', 'REMESH'])
        self.assertEqual(tris(part), before)

        sub = part.modifiers[0]
        part.modifiers.remove(part.modifiers[1])
        sub.render_levels = 3
        with self.assertRaisesRegex(ValueError, '2'):
            kit.apply_modifiers(part)
        self.assertEqual(tris(part), before)
        sub.render_levels = 2
        sub.levels = 3
        with self.assertRaisesRegex(ValueError, '2'):
            kit.apply_modifiers(part)
        self.assertEqual(tris(part), before)

    def test_shared_mesh_is_isolated_when_applying_to_one_part(self):
        part = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        sibling = part.copy()
        bpy.context.scene.collection.objects.link(sibling)
        before = tris(sibling)
        part.modifiers.new('bev', 'BEVEL').width = 0.01
        self.assertGreater(kit.apply_modifiers(part), before)
        self.assertNotEqual(part.data, sibling.data)
        self.assertEqual(tris(sibling), before)

    def test_apply_failure_restores_pose_position(self):
        part = kit.add_part('chest', 'box', (0.3, 0.2, 0.3), name='keyed_part')
        part.shape_key_add(name='Basis')
        part.shape_key_add(name='Shape')
        part.modifiers.new('sub', 'SUBSURF').levels = 1
        with self.assertRaisesRegex(ValueError, 'keyed_part.*sub'):
            kit.apply_modifiers(part)
        self.assertEqual(kit.armature().data.pose_position, 'POSE')
        self.assertEqual([m.name for m in part.modifiers], ['sub'])
