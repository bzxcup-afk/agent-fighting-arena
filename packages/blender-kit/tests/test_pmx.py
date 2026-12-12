import os
import tempfile
import unittest
from pathlib import Path

from arena_kit.pmx import PmxVertex, bone_tail, read_pmx
from pmx_fixture import humanoid_model, write_pmx


class PmxTest(unittest.TestCase):
    def roundtrip(self, model, **kw):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'm.pmx')
            write_pmx(model, p, **kw)
            return read_pmx(p)

    def test_roundtrip_all_encodings_and_index_sizes(self):
        src = humanoid_model()
        for enc in (0, 1):
            for size in (1, 2, 4):
                if size == 1 and len(src.vertices) > 127:
                    continue
                m = self.roundtrip(src, encoding=enc, index_size=size)
                self.assertEqual([b.name for b in m.bones], [b.name for b in src.bones])
                self.assertEqual([b.parent for b in m.bones], [b.parent for b in src.bones])
                self.assertEqual(m.faces, src.faces)
                self.assertEqual(m.textures, ['tex\\skin.png'])
                self.assertEqual((m.materials[0].name, m.materials[0].texture, m.materials[0].triangles), ('身体', 0, 2))
                self.assertAlmostEqual(m.vertices[3].pos[1], 14.5, places=5)

    def test_weight_kinds(self):
        src = humanoid_model()
        src.vertices[:4] = [
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1,), (1.0,), 0),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1, 2), (0.25, 0.75), 1),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1, 2, 3, 4), (0.1, 0.2, 0.3, 0.4), 2),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (2, 3), (0.6, 0.4), 3),
        ]
        m = self.roundtrip(src)
        self.assertEqual([v.kind for v in m.vertices[:4]], [0, 1, 2, 3])
        self.assertEqual(m.vertices[1].bones, (1, 2))
        self.assertAlmostEqual(m.vertices[1].weights[1], 0.75, places=6)
        self.assertEqual(m.vertices[2].bones, (1, 2, 3, 4))
        self.assertEqual(m.vertices[3].bones, (2, 3))  # SDEF 当 BDEF2 读

    def test_pmx21_qdef(self):
        src = humanoid_model()
        src.vertices[0] = PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1, 2, 3, 4), (0.25,) * 4, 4)
        model = self.roundtrip(src, version=2.1)
        self.assertEqual(model.vertices[0], src.vertices[0])

    def test_bone_tail(self):
        m = self.roundtrip(humanoid_model())
        i = [b.name for b in m.bones].index('頭')
        for got, want in zip(bone_tail(m, i), (0.0, 18.2, 0.0)):
            self.assertAlmostEqual(got, want, places=5)  # PMX 存 float32

    def test_rejects_non_pmx(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'x.pmx')
            with open(p, 'wb') as fh:
                fh.write(b'PMD 1234')
            with self.assertRaises(ValueError):
                read_pmx(p)

    def test_rejects_truncated_vertices(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'truncated.pmx'
            write_pmx(humanoid_model(), path)
            path.write_bytes(path.read_bytes()[:100])
            with self.assertRaisesRegex(ValueError, 'PMX 数据长度无效'):
                read_pmx(path)

    def test_rejects_cyclic_parent_chain(self):
        src = humanoid_model()
        src.bones[0].parent = 1  # 骨 1 原本就以骨 0 为父骨
        with self.assertRaisesRegex(ValueError, '父骨形成循环'):
            self.roundtrip(src)

    @unittest.skipUnless(os.environ.get('ARENA_PMX_SAMPLE'), '没挂载真实样本')
    def test_real_sample(self):
        m = read_pmx(os.environ['ARENA_PMX_SAMPLE'])
        self.assertEqual((len(m.vertices), len(m.faces) // 3, len(m.bones), len(m.materials), len(m.textures)), (75474, 103317, 849, 11, 8))
        self.assertEqual(sum(x.triangles for x in m.materials), 103317)
        arm = m.bones[[b.name for b in m.bones].index('左腕')]
        self.assertGreater(arm.pos[0], 0)  # 角色左手在 +X
