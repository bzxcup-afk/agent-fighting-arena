import json
import os
import struct
import tempfile
import unittest

import bpy
import arena_kit as kit
from pmx_fixture import humanoid_model, write_pmx


def make_png(path, size=8, alpha=1.0):
    img = bpy.data.images.new('tmp', size, size, alpha=True)
    img.pixels = [0.8, 0.6, 0.5, alpha] * (size * size)
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


class ImportPmxTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.dir = directory.name
        os.makedirs(os.path.join(self.dir, 'textures'))
        make_png(os.path.join(self.dir, 'textures', 'skin.png'))
        self.model = humanoid_model(hair=4)
        self.model.textures = ['Textures\\SKIN.PNG']  # Windows 路径与大小写
        self.path = os.path.join(self.dir, 'm.pmx')

    def test_builds_bound_mesh(self):
        write_pmx(self.model, self.path)
        report = kit.import_pmx(self.path)
        ob = bpy.data.objects['pmx_body']
        self.assertEqual(ob.parent, self.obj)
        self.assertEqual([m.type for m in ob.modifiers], ['ARMATURE'])
        bones = set(self.obj.data.bones.keys())
        self.assertTrue({g.name for g in ob.vertex_groups} <= bones)
        self.assertIn('decor_kami1_1', bones)
        self.assertEqual(report['decorBones'], 3)
        i = [b.name for b in self.model.bones].index('左手首')
        h = self.obj.data.bones['hand_L'].head_local
        self.assertLess((ob.data.vertices[i].co - h).length, 1e-5)
        mat = ob.data.materials[0]
        self.assertEqual(mat.name, 'pmx_00_身体')
        tex = [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE']
        self.assertEqual(len(tex), 1)
        self.assertTrue(tex[0].image.filepath.lower().endswith('skin.png'))

    def test_degenerate_faces_skipped_and_materials_aligned(self):
        self.model.faces = [0, 0, 1, 2, 3, 4, 5, 6, 7]  # 第 1 面退化
        self.model.materials[0].triangles = 1
        from arena_kit.pmx import PmxMaterial
        self.model.materials.append(PmxMaterial('衣', (1, 1, 1, 1), 0, 2))
        write_pmx(self.model, self.path)
        kit.import_pmx(self.path)
        me = bpy.data.objects['pmx_body'].data
        self.assertEqual(len(me.polygons), 2)
        self.assertEqual([p.material_index for p in me.polygons], [1, 1])
        self.assertEqual(tuple(me.polygons[0].vertices), (2, 4, 3))

    def test_exports_in_showcase(self):
        make_png(os.path.join(self.dir, 'textures', 'skin.png'), alpha=0.4)
        os.mkdir(os.path.join(self.dir, 'PBR'))
        for name in ('normal', 'orm', 'emissive'):
            make_png(os.path.join(self.dir, 'PBR', 'skin_%s.png' % name))
        write_pmx(self.model, self.path)
        kit.import_pmx(self.path, max_texture=4)
        with tempfile.TemporaryDirectory() as out:
            meta = kit.export(out)
            with open(os.path.join(out, 'fighter.glb'), 'rb') as glb:
                _, _, _, size, _ = struct.unpack('<4sIIII', glb.read(20))
                exported = json.loads(glb.read(size))
        material = exported['materials'][0]
        self.assertEqual(material['alphaMode'], 'MASK')
        self.assertIn('normalTexture', material)
        self.assertIn('metallicRoughnessTexture', material['pbrMetallicRoughness'])
        self.assertIn('emissiveTexture', material)
        self.assertEqual(len(exported['images']), 4)
        self.assertIn('idle', meta['actions'])

    def test_needs_showcase(self):
        kit.reset()
        kit.new_fighter()
        write_pmx(self.model, self.path)
        with self.assertRaises(ValueError):
            kit.import_pmx(self.path)
