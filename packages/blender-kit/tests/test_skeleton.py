import unittest

import bpy
import arena_kit as kit


class SkeletonTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def test_all_bones_created_with_parents_and_heads(self):
        bones = self.obj.data.bones
        self.assertEqual(sorted(b.name for b in bones), sorted(b['name'] for b in kit.SKELETON['bones'] if not b.get('group')))
        for spec in kit.SKELETON['bones']:
            if spec.get('group'):
                continue  # 可选骨骼只在 body.wings / body.tail 为 true 时建（见 test_body）
            b = bones[spec['name']]
            self.assertEqual(b.parent.name if b.parent else None, spec['parent'])
            for got, want in zip(b.head_local, spec['head']):
                self.assertAlmostEqual(got, want, places=5)

    def test_scene_runs_at_60_fps(self):
        self.assertEqual(bpy.context.scene.render.fps, 60)

    def test_weapon_tip_moves_along_weapon(self):
        kit.set_weapon_tip('R', 1.0)
        self.assertAlmostEqual(self.obj.data.bones['weapon_R_tip'].head_local.x, 1.0, places=4)

    def test_weapon_tip_rejects_bad_length_and_side(self):
        with self.assertRaises(ValueError):
            kit.set_weapon_tip('R', 3.0)
        with self.assertRaises(ValueError):
            kit.set_weapon_tip('X', 0.5)

    def test_armature_requires_new_fighter(self):
        kit.reset()
        with self.assertRaises(RuntimeError):
            kit.armature()
