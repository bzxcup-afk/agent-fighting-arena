import unittest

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
