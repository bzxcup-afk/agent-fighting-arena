import json
import os
import shutil
import struct
import tempfile
import unittest

import bpy

import arena_kit as kit


class ExportTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()
        self.out = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.out, ignore_errors=True)

    def test_empty_fighter_gets_all_defaults_and_default_body(self):
        meta = kit.export(self.out)
        self.assertEqual(sorted(meta['defaults']), sorted(kit.COMMON))
        self.assertTrue(meta['defaultBody'])
        self.assertEqual(meta['parts'], 0)
        self.assertGreater(os.path.getsize(os.path.join(self.out, 'fighter.glb')), 1000)
        with open(os.path.join(self.out, 'anim.json'), encoding='utf-8') as fh:
            saved = json.load(fh)
        self.assertEqual(saved['fps'], 60)
        self.assertEqual(saved['skeleton'], 'arena-humanoid-1')
        self.assertEqual(saved['actions']['idle']['start'], 1)

    def test_author_actions_and_parts_are_kept(self):
        kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        kit.make_action('idle', 20, [(1, kit.STANCE), (20, kit.STANCE)])
        kit.make_action('move_5L', 30, [(1, {}), (12, {'upperArm_R': {'pitch': 90}}), (30, {})], active=(12, 14))
        meta = kit.export(self.out)
        self.assertNotIn('idle', meta['defaults'])
        self.assertEqual(len(meta['defaults']), 14)
        self.assertFalse(meta['defaultBody'])
        self.assertEqual(meta['parts'], 1)
        self.assertEqual(meta['actions']['move_5L'], {'start': 1, 'end': 30, 'markers': {'active_end': 14, 'active_start': 12}, 'keys': 3})

    def test_skin_with_unknown_group_rejected(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        s.vertex_groups.new(name='cloth_extra').add([0], 0.5, 'REPLACE')
        with self.assertRaisesRegex(ValueError, 'cloth_extra'):
            kit.export(self.out)

    def test_skin_with_unweighted_vertex_rejected(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        for g in s.vertex_groups:
            g.remove([0])
        with self.assertRaisesRegex(ValueError, '没有权重'):
            kit.export(self.out)

    def test_sleeve_exports_as_gltf_skin(self):
        kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        meta = kit.export(self.out)
        self.assertEqual(meta['parts'], 1)
        with open(os.path.join(self.out, 'fighter.glb'), 'rb') as fh:
            fh.read(12)
            length, chunk_type = struct.unpack('<I4s', fh.read(8))
            self.assertEqual(chunk_type, b'JSON')
            gltf = json.loads(fh.read(length))
        self.assertTrue(any('skin' in n for n in gltf['nodes'] if 'mesh' in n))

    def test_anim_json_records_author_key_count(self):
        kit.make_action('move_5L', 20, [(1, {}), (6, {}), (12, {}), (20, {})], active=(10, 12))
        meta = kit.export(self.out)
        self.assertEqual(meta['actions']['move_5L']['keys'], 4)

    def test_lock_keys_do_not_count_as_author_keys(self):
        kit.make_action('move_5L', 20, [(1, {}), (20, {})], lock={'L': (1, 20)})
        meta = kit.export(self.out)
        self.assertEqual(meta['actions']['move_5L']['keys'], 2)

    def test_bpy_made_action_has_no_key_count(self):
        import bpy
        act = bpy.data.actions.new('raw')
        act.use_fake_user = True
        meta = kit.export(self.out)
        self.assertNotIn('keys', meta['actions']['raw'])

    def test_pose_with_replaces_only_named_bones(self):
        p = kit.pose_with(kit.STANCE, upperArm_R={'pitch': 90})
        self.assertEqual(p['upperArm_R'], {'pitch': 90})
        self.assertEqual(p['foreArm_R'], kit.STANCE['foreArm_R'])
        self.assertIsNot(p['foreArm_R'], kit.STANCE['foreArm_R'])

    def test_every_default_action_is_well_formed(self):
        self.assertEqual(sorted(kit.DEFAULT_ACTIONS), sorted(kit.COMMON))
        for name, (length, keys) in kit.DEFAULT_ACTIONS.items():
            self.assertEqual(keys[0][0], 1, name)
            self.assertTrue(all(1 <= f <= length for f, _ in keys), name)


class ExportGuardTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()
        out = tempfile.TemporaryDirectory()
        self.addCleanup(out.cleanup)
        self.out = out.name

    def add_textured_part(self, name, image):
        material = kit.material('mat_' + name)
        tree = material.node_tree
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tree.links.new(tex.outputs['Color'], tree.nodes.get('Principled BSDF').inputs['Base Color'])
        return kit.add_part('chest', 'box', (0.1, 0.1, 0.1), material=material, name=name)

    def test_leftover_modifier_names_part_and_modifier(self):
        part = kit.add_part('chest', 'box', (0.3, 0.2, 0.3), name='vest')
        part.modifiers.new('vest_detail', 'SUBSURF')
        with self.assertRaisesRegex(ValueError, 'vest.*vest_detail.*apply_modifiers'):
            kit.export(self.out)

    def test_more_than_four_images_names_images_and_suggests_atlas(self):
        for i in range(5):
            self.add_textured_part('pat%d' % i, bpy.data.images.new('img%d' % i, 64, 64))
        with self.assertRaisesRegex(ValueError, 'img0.*img4.*上限 4.*图集'):
            kit.export(self.out)

    def test_reused_image_counts_once(self):
        image = bpy.data.images.new('shared', 64, 64)
        for i in range(5):
            self.add_textured_part('mat%d' % i, image)
        self.assertEqual(kit.export(self.out)['parts'], 5)

    def test_unlinked_image_node_not_counted(self):
        for i in range(4):
            self.add_textured_part('pat%d' % i, bpy.data.images.new('img%d' % i, 64, 64))
        stray = kit.material('stray')
        stray.node_tree.nodes.new('ShaderNodeTexImage').image = bpy.data.images.new('unused', 64, 64)
        kit.add_part('head', 'box', (0.1, 0.1, 0.1), material=stray)
        self.assertEqual(kit.export(self.out)['parts'], 5)

    def test_image_as_base_and_roughness_counts_twice_like_gltf(self):
        both = kit.texture('both', 64, color_space='Non-Color')
        material = kit.material('dual', roughness_map=both)
        tree = material.node_tree
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = both
        tree.links.new(tex.outputs['Color'], tree.nodes.get('Principled BSDF').inputs['Base Color'])
        kit.add_part('chest', 'box', (0.1, 0.1, 0.1), material=material, uv='box')
        kit.export(self.out)
        with open(os.path.join(self.out, 'fighter.glb'), 'rb') as fh:
            fh.read(12)
            length, _ = struct.unpack('<I4s', fh.read(8))
            gltf = json.loads(fh.read(length))
        self.assertEqual(len(gltf.get('textures', [])), 2)
        for i in range(3):
            self.add_textured_part('pat%d' % i, bpy.data.images.new('img%d' % i, 64, 64))
        with self.assertRaisesRegex(ValueError, '5 张'):
            kit.export(self.out)

    def test_nested_mesh_modifier_and_triangles_checked(self):
        parent = kit.add_part('chest', 'box', (0.3, 0.2, 0.3), name='vest')
        child = kit.add_part('chest', 'box', (0.1, 0.1, 0.1), name='pad')
        child.parent = parent
        child.modifiers.new('pad_round', 'SUBSURF')
        with self.assertRaisesRegex(ValueError, 'pad.*pad_round'):
            kit.export(self.out)
        child.modifiers.clear()
        for name, segments in (('bigball', 128), ('midball', 96)):
            kit.add_part('head', 'sphere', (0.1, 0.1, 0.1), segments=segments, name=name).parent = parent
        with self.assertRaisesRegex(ValueError, 'bigball'):
            kit.export(self.out)

    def test_oversized_image_names_image_and_limit(self):
        self.add_textured_part('plate', bpy.data.images.new('wide', 2049, 1))
        with self.assertRaisesRegex(ValueError, 'wide.*2048'):
            kit.export(self.out)

    def test_triangle_budget_names_costliest_parts(self):
        kit.add_part('chest', 'sphere', (0.2, 0.2, 0.2), segments=128, name='huge')
        kit.add_part('head', 'sphere', (0.1, 0.1, 0.1), segments=96, name='big')
        with self.assertRaisesRegex(ValueError, '20000.*huge.*big'):
            kit.export(self.out)


class FpsLockTest(unittest.TestCase):
    def test_export_forces_60_fps(self):
        import bpy
        kit.reset()
        kit.new_fighter()
        bpy.context.scene.render.fps = 30
        out = tempfile.mkdtemp()
        try:
            kit.export(out)
            self.assertEqual(bpy.context.scene.render.fps, 60)
        finally:
            shutil.rmtree(out, ignore_errors=True)


class PureBpyBodyTest(unittest.TestCase):
    def test_mesh_made_with_bpy_counts_as_custom_body(self):
        import bpy
        import bmesh
        kit.reset()
        arm = kit.new_fighter()
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=0.3)
        me = bpy.data.meshes.new('my_torso')
        bm.to_mesh(me)
        bm.free()
        obj = bpy.data.objects.new('my_torso', me)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = arm
        obj.parent_type = 'BONE'
        obj.parent_bone = 'chest'
        out = tempfile.mkdtemp()
        try:
            meta = kit.export(out)
            self.assertFalse(meta['defaultBody'])
            self.assertEqual(meta['parts'], 1)
            self.assertIsNone(bpy.data.objects.get('default_chest'))
        finally:
            shutil.rmtree(out, ignore_errors=True)


def _face_key(verts):
    k = verts.index(min(verts))
    return tuple(verts[k:] + verts[:k])


class CanonicalMeshTest(unittest.TestCase):
    """bmesh 的 spin/uvsphere 产出的面顺序随内存地址变化，导出前必须排成规范顺序。"""

    def setUp(self):
        kit.reset()
        kit.new_fighter()
        self.out = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.out, ignore_errors=True)

    def test_export_sorts_faces_canonically_and_keeps_geometry(self):
        parts = [kit.add_part('head', 'sphere', (0.1, 0.1, 0.1)),
                 kit.add_part('chest', 'capsule', (0.05, 0.3)),
                 kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.1), (0.1, 0.0), (0.0, 0.1)])]
        before = {p.name: sorted(_face_key(list(f.vertices)) for f in p.data.polygons) for p in parts}
        kit.export(self.out)
        for p in parts:
            keys = [_face_key(list(f.vertices)) for f in p.data.polygons]
            self.assertEqual(keys, sorted(keys), p.name)
            self.assertEqual(keys, before[p.name], p.name)
