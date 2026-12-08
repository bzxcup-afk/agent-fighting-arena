import json
import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
import numpy as np

import arena_kit as kit


def pixels(image):
    width, height = image.size
    data = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(height, width, 4)


class TextureTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_solid_fills_every_pixel(self):
        image = kit.texture('cloth', 64, [{'type': 'solid', 'color': (0.2, 0.4, 0.6)}])
        self.assertEqual(tuple(image.size), (64, 64))
        np.testing.assert_allclose(pixels(image), np.broadcast_to((0.2, 0.4, 0.6, 1), (64, 64, 4)),
                                   atol=1 / 255, rtol=0)

    def test_same_params_same_pixels_seed_changes_noise(self):
        layers = [{'type': 'solid', 'color': (0.5, 0.5, 0.5)},
                  {'type': 'noise', 'color': (0, 0, 0), 'color2': (1, 1, 1), 'scale': 8}]
        a = pixels(kit.texture('a', 128, layers, seed=1))
        b = pixels(kit.texture('b', 128, layers, seed=1))
        c = pixels(kit.texture('c', 128, layers, seed=2))
        np.testing.assert_array_equal(a, b)
        self.assertFalse(np.array_equal(a, c))

    def test_checker_alternates(self):
        image = kit.texture('chk', 64, [{'type': 'checker', 'color': (0, 0, 0), 'count': 2}])
        px = pixels(image)
        self.assertNotEqual(px[8, 8, 0], px[8, 40, 0])
        self.assertEqual(px[8, 8, 0], px[40, 40, 0])

    def test_default_gradient_runs_along_v_and_stitches_overlay_it(self):
        image = kit.texture('seams', 64, [
            {'type': 'gradient', 'color': (0, 0, 0), 'color2': (1, 0, 0)},
            {'type': 'stitch', 'color': (0, 1, 0), 'at': (0.5,), 'width': 0.04, 'dashes': 1},
        ])
        px = pixels(image)
        self.assertLess(px[8, 8, 0], px[56, 8, 0])
        self.assertEqual(px[8, 8, 0], px[8, 40, 0])
        self.assertEqual(px[32, 8, 1], 1)
        self.assertEqual(px[32, 40, 1], 0)

    def test_weave_shades_base_using_opacity(self):
        base = [{'type': 'solid', 'color': (0.8, 0.6, 0.4)}]
        plain = pixels(kit.texture('plain', 64, base))
        weave = {'type': 'weave', 'count': 4, 'amount': 0.5}
        shaded = pixels(kit.texture('weave', 64, base + [weave]))
        self.assertTrue(np.all(shaded <= plain))
        self.assertLess(shaded[0, 0, 0], shaded[7, 7, 0])
        np.testing.assert_array_equal(pixels(kit.texture('hidden', 64, base + [{**weave, 'opacity': 0}])), plain)

    def test_bad_size_layer_and_param_raise(self):
        with self.assertRaisesRegex(ValueError, '64'):
            kit.texture('x', 100, [])
        with self.assertRaisesRegex(ValueError, 'sparkle'):
            kit.texture('x', 64, [{'type': 'sparkle'}])
        with self.assertRaisesRegex(ValueError, 'count'):
            kit.texture('x', 64, [{'type': 'stripes', 'color': (1, 1, 1), 'count': 0}])
        with self.assertRaisesRegex(ValueError, 'color'):
            kit.texture('x', 64, [{'type': 'solid', 'color': (1, float('nan'), 1)}])
        with self.assertRaisesRegex(ValueError, 'at'):
            kit.texture('x', 64, [{'type': 'stitch', 'color': (1, 1, 1), 'at': (1.5,)}])
        with self.assertRaisesRegex(ValueError, 'seed'):
            kit.texture('x', 64, seed=0.5)

    def test_normal_texture_is_non_color_and_flat_when_no_height(self):
        image = kit.normal_texture('n', 64, [{'type': 'solid', 'color': (0.5, 0.5, 0.5)}])
        self.assertEqual(image.colorspace_settings.name, 'Non-Color')
        np.testing.assert_allclose(pixels(image)[0, 0], (0.5, 0.5, 1, 1), atol=1 / 255, rtol=0)

    def test_normal_texture_tilts_on_stripes(self):
        image = kit.normal_texture('n', 64, [{'type': 'stripes', 'color': (0, 0, 0), 'count': 4, 'axis': 'u'}],
                                   strength=2.0)
        px = pixels(image)
        self.assertLess(px[8, :, 0].min(), 0.5)
        self.assertGreater(px[8, :, 0].max(), 0.5)
        np.testing.assert_allclose(px[..., 1], 0.5, atol=1 / 255, rtol=0)

    def test_images_are_packed_png(self):
        image = kit.texture('emb', 64, [{'type': 'solid', 'color': (1, 0, 0)}])
        self.assertIsNotNone(image.packed_file)
        self.assertEqual(image.packed_file.data[:8], b'\x89PNG\r\n\x1a\n')


class MaterialMapTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_no_maps_keeps_plain_node_tree(self):
        m = kit.material('plain', color=(1, 0, 0), roughness=0.2, alpha=0.5)
        self.assertEqual(sorted(n.type for n in m.node_tree.nodes), ['BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'])
        inputs = m.node_tree.nodes['Principled BSDF'].inputs
        self.assertEqual(tuple(inputs['Base Color'].default_value), (1, 0, 0, 1))
        self.assertAlmostEqual(inputs['Roughness'].default_value, 0.2)
        self.assertEqual(inputs['Alpha'].default_value, 0.5)
        self.assertEqual(m.surface_render_method, 'BLENDED')

    def test_base_color_map_links_image(self):
        image = kit.texture('c', 64, [{'type': 'solid', 'color': (0, 1, 0)}])
        m = kit.material('tex', base_color_map=image)
        link = m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].links[0]
        self.assertEqual(link.from_node.type, 'TEX_IMAGE')
        self.assertEqual(link.from_node.image, image)

    def test_normal_and_roughness_maps_link_data_channels(self):
        normal = kit.normal_texture('n', 64, [{'type': 'weave', 'count': 8}])
        roughness = kit.texture('r', 64, color_space='Non-Color')
        m = kit.material('full', normal_map=normal, normal_strength=0.6, roughness_map=roughness)
        inputs = m.node_tree.nodes['Principled BSDF'].inputs
        nm = inputs['Normal'].links[0].from_node
        self.assertEqual(nm.type, 'NORMAL_MAP')
        self.assertEqual(nm.inputs['Color'].links[0].from_node.image, normal)
        self.assertAlmostEqual(nm.inputs['Strength'].default_value, 0.6)
        sep = inputs['Roughness'].links[0].from_node
        self.assertEqual(sep.type, 'SEPARATE_COLOR')
        self.assertEqual(sep.inputs['Color'].links[0].from_node.image, roughness)
        self.assertEqual(inputs['Roughness'].links[0].from_socket.name, 'Green')

    def test_srgb_images_as_data_maps_raise(self):
        image = kit.texture('srgb', 64)
        for param in ('normal_map', 'roughness_map'):
            with self.subTest(param=param), self.assertRaisesRegex(ValueError, 'Non-Color'):
                kit.material('bad', **{param: image})

    def test_non_color_image_as_base_color_raises(self):
        data = kit.texture('data', 64, color_space='Non-Color')
        with self.assertRaisesRegex(ValueError, 'base_color_map.*sRGB'):
            kit.material('wrong', base_color_map=data)

    def test_generated_material_embeds_all_three_maps_in_glb(self):
        base = kit.texture('albedo', 64, [{'type': 'solid', 'color': (0, 1, 0)}])
        normal = kit.normal_texture('normal', 64, [{'type': 'weave', 'count': 8}])
        roughness = kit.texture('rough', 64, [{'type': 'solid', 'color': (0.2, 0.4, 0.6)}], color_space='Non-Color')
        material = kit.material('mapped', color=(1, 0, 0), metallic=0.3, base_color_map=base,
                                normal_map=normal, roughness_map=roughness, normal_strength=0.6)
        bpy.ops.mesh.primitive_plane_add()
        bpy.context.object.data.materials.append(material)
        with TemporaryDirectory() as temp:
            path = Path(temp, 'material.glb')
            bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True)
            blob = path.read_bytes()
        json_length = struct.unpack_from('<I', blob, 12)[0]
        gltf = json.loads(blob[20:20 + json_length])
        material = gltf['materials'][0]
        pbr = material['pbrMetallicRoughness']
        self.assertEqual(pbr.get('baseColorFactor', [1, 1, 1, 1]), [1, 1, 1, 1])
        self.assertAlmostEqual(material['normalTexture']['scale'], 0.6)
        maps = (pbr['baseColorTexture'], material['normalTexture'], pbr['metallicRoughnessTexture'])
        images = [gltf['images'][gltf['textures'][texture['index']]['source']] for texture in maps]
        self.assertEqual(len({image['bufferView'] for image in images}), 3)
        self.assertTrue(all(image['mimeType'] == 'image/png' and 'uri' not in image for image in images))
