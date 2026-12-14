import json
import math
import os
import unittest

from arena_kit.body import STANDARD, scale_skeleton
from arena_kit.pmx import PmxVertex, read_pmx
from arena_kit.pmx_fit import fit, to_blender
from pmx_fixture import humanoid_model


def target(rest_pose='a-pose'):
    return {b['name']: (tuple(v / 1000 for v in b['head']), tuple(v / 1000 for v in b['tail'])) for b in scale_skeleton(STANDARD, rest_pose)}


def vidx(model, bone):
    return [b.name for b in model.bones].index(bone)  # humanoid_model 的第 i 个顶点在第 i 根骨头头部


class FitTest(unittest.TestCase):
    def assertNear(self, a, b, tol=1e-6):
        self.assertLess(math.dist(a, b), tol, (a, b))

    def test_axes(self):
        self.assertEqual(to_blender((1, 2, -3)), (0.24, 0.08, 0.16))  # 面朝 -Z → +X，左 +X → +Y

    def test_joints_land_on_target(self):
        m, t = humanoid_model(), target()
        r = fit(m, t)
        for src, dst in (('左腕', 'upperArm_L'), ('首', 'neck'), ('左足', 'thigh_L'), ('右ひざ', 'shin_R'), ('左足首', 'foot_L')):
            self.assertNear(r.positions[vidx(m, src)], t[dst][0])
        for src, dst in (('左ひじ', 'foreArm_L'), ('左手首', 'hand_L'), ('右手首', 'hand_R')):  # 手臂整体等比，肘腕近似对齐
            self.assertNear(r.positions[vidx(m, src)], t[dst][0], 0.01)
        self.assertEqual(r.weights[vidx(m, '左手首')], [('hand_L', 1.0)])
        self.assertEqual(r.weights[vidx(m, '左腕捩')], [('upperArm_L', 1.0)])
        self.assertEqual(r.weights[vidx(m, '左肩')], [('chest', 1.0)])

    def test_torso_keeps_source_proportions(self):
        m, t = humanoid_model(), target()
        for i, b in enumerate(m.bones):  # 头放低、腰抬高：脖子和躯干与标准骨架不同长
            dy = -1.0 if b.name == '頭' else 1.5 if b.name in ('上半身', '下半身') else 0.0
            if dy:
                b.pos = (b.pos[0], b.pos[1] + dy, b.pos[2])
                v = m.vertices[i]
                m.vertices[i] = PmxVertex((v.pos[0], v.pos[1] + dy, v.pos[2]), v.normal, v.uv, v.bones, v.weights, v.kind)
        r = fit(m, t)
        scale = r.report['scale']
        pos = {n: r.positions[vidx(m, n)] for n in ('首', '頭', '上半身', '上半身2')}
        self.assertNear(pos['首'], t['neck'][0])
        for a, b in (('首', '頭'), ('上半身', '首'), ('上半身2', '首')):  # 躯干和头整体平移，相对位置只随统一缩放变
            src = math.dist(to_blender(m.bones[vidx(m, a)].pos), to_blender(m.bones[vidx(m, b)].pos)) * scale
            self.assertAlmostEqual(math.dist(pos[a], pos[b]), src, places=6)

    def test_arm_keeps_source_proportions(self):
        m, t = humanoid_model(), target()
        elbow, wrist = m.bones[vidx(m, '左ひじ')].pos, m.bones[vidx(m, '左手首')].pos
        shift = tuple(0.15 * (e - w) for e, w in zip(elbow, wrist))  # 前臂缩短 15%，手整体内移
        for i, b in enumerate(m.bones):
            if b.name in ('左手首', '左中指１'):
                b.pos = tuple(p + d for p, d in zip(b.pos, shift))
                v = m.vertices[i]
                m.vertices[i] = PmxVertex(b.pos, v.normal, v.uv, v.bones, v.weights, v.kind)
        r = fit(m, t)
        scale = r.report['scale']
        src = {n: to_blender(m.bones[vidx(m, n)].pos) for n in ('左腕', '左ひじ', '左手首', '左中指１')}
        out = {n: r.positions[vidx(m, n)] for n in src}
        self.assertNear(out['左腕'], t['upperArm_L'][0])
        self.assertNear(out['左手首'], t['hand_L'][0], 0.01)  # 肩到腕的总长仍对齐骨架（攻击距离不变）
        upper = math.dist(out['左腕'], out['左ひじ']) / math.dist(src['左腕'], src['左ひじ'])
        fore = math.dist(out['左ひじ'], out['左手首']) / math.dist(src['左ひじ'], src['左手首'])
        self.assertAlmostEqual(upper, fore, places=6)  # 上臂和前臂同一伸缩比
        hand = math.dist(out['左手首'], out['左中指１']) / math.dist(src['左手首'], src['左中指１'])
        self.assertAlmostEqual(hand, scale, places=6)  # 手掌保持原大小（只随统一缩放）

    def test_weights_merge_and_normalize(self):
        m = humanoid_model()
        ids = [vidx(m, n) for n in ('左腕', '左腕捩', '左ひじ', '左中指１')]
        m.vertices[0] = PmxVertex((2, 16, 0), (0, 0, -1), (0, 0), tuple(ids), (0.4, 0.3, 0.2, 0.1), 2)
        w = fit(m, target()).weights[0]
        self.assertEqual([n for n, _ in w], ['upperArm_L', 'foreArm_L', 'hand_L'])
        self.assertAlmostEqual(sum(x for _, x in w), 1.0, places=9)
        self.assertAlmostEqual(dict(w)['upperArm_L'], 0.7, places=6)

    def test_hair_becomes_thinned_decor_chain(self):
        m = humanoid_model(hair=4)
        r = fit(m, target(), segments=3)
        self.assertEqual(len(r.decor), 1)
        c = r.decor[0]
        self.assertEqual((c.name, c.parent, len(c.points)), ('kami1', 'head', 4))
        # 4 节抽成 3 节：保留下标 {k*4//3} = {0, 1, 2}，kami4 并入第 3 节
        self.assertEqual(r.weights[vidx(m, 'kami1')], [('decor_kami1_1', 1.0)])
        self.assertEqual(r.weights[vidx(m, 'kami2')], [('decor_kami1_2', 1.0)])
        self.assertEqual(r.weights[vidx(m, 'kami4')], [('decor_kami1_3', 1.0)])
        self.assertEqual(r.report['chains'][0]['pmx'], ['kami1', 'kami2', 'kami3', 'kami4'])

    def test_decor_budget_zero_folds_to_anchor(self):
        m = humanoid_model(hair=4)
        r = fit(m, target(), max_decor=0)
        self.assertEqual(r.decor, [])
        self.assertEqual(r.weights[vidx(m, 'kami3')], [('head', 1.0)])
        self.assertEqual(r.report['rigid'], ['kami1'])

    def test_lower_body_chains_take_budget_first(self):
        m = humanoid_model(hair=4)
        bones = m.bones
        names = [b.name for b in bones]
        lower = names.index('下半身')
        for k in range(3):  # 骨盆下一条 3 节裙摆链，每节只有 1 个顶点（比 4 节头发轻）
            parent = lower if k == 0 else len(bones) - 1
            bones.append(type(bones[0])('qun%d' % (k + 1), parent, (0.0, 11.0 - 3.0 * k, -1.5), -1, (0.0, -1.0, 0.0)))
            m.vertices.append(PmxVertex(bones[-1].pos, (0.0, 0.0, -1.0), (0.25, 0.75), (len(bones) - 1,), (1.0,), 0))
        r = fit(m, target(), segments=3, max_decor=3)
        self.assertEqual([c.parent for c in r.decor], ['pelvis'])
        self.assertEqual(r.report['rigid'], ['kami1'])

    def test_coincident_chain_joints_merge(self):
        m = humanoid_model(hair=4)
        m.bones[vidx(m, 'kami3')].pos = m.bones[vidx(m, 'kami2')].pos  # 第 2、3 节重合
        r = fit(m, target(), segments=4)
        pts = r.decor[0].points
        self.assertTrue(all(math.dist(a, b) >= 0.005 for a, b in zip(pts, pts[1:])))

    def test_fallbacks_for_missing_bones(self):
        m = humanoid_model()
        for b in m.bones:
            if b.name in ('上半身2', '左中指１', '右つま先'):
                b.name += '_gone'
        r = fit(m, target())
        self.assertNear(r.positions[vidx(m, '左手首')], target()['hand_L'][0])
        self.assertEqual(r.weights[vidx(m, '上半身2_gone')][0][0], 'spine')

    def test_missing_neck_raises(self):
        m = humanoid_model()
        m.bones[vidx(m, '首')].name = 'neck?'
        with self.assertRaises(ValueError):
            fit(m, target())

    def test_length_clamp_reported(self):
        m = humanoid_model()
        for b in m.bones:  # 左前臂拉长到 2 倍
            if b.name in ('左手首', '左中指１'):
                b.pos = (b.pos[0] * 1.9, b.pos[1] - 3.0, b.pos[2])
        self.assertIn('foreArm_L', fit(m, target()).report['clamped'])

    @unittest.skipUnless(os.environ.get('ARENA_PMX_SAMPLE'), '没挂载真实样本')
    def test_real_sample_report(self):
        result = fit(read_pmx(os.environ['ARENA_PMX_SAMPLE']), target())
        print('ARENA_PMX_REPORT ' + json.dumps(result.report, ensure_ascii=False))
        self.assertLessEqual(result.report['decorBones'], 64)
        self.assertTrue(0.9 < result.report['scale'] < 1.2)
        self.assertTrue(all(len(weights) <= 4 for weights in result.weights))
