# packages/blender-kit/tests/test_body.py
import json
import os
import tempfile
import unittest

import arena_kit as kit
from arena_kit.body import body_from_dir, scale_skeleton, tdiv

HERE = os.path.dirname(os.path.abspath(__file__))


class BodyTest(unittest.TestCase):
    def test_tdiv_truncates_toward_zero(self):
        self.assertEqual(tdiv(-127500, 1000), -127)
        self.assertEqual(tdiv(127500, 1000), 127)

    def test_matches_golden_fixture(self):
        with open(os.path.join(HERE, 'body-fixture.json'), encoding='utf-8') as fh:
            cases = json.load(fh)['cases']
        self.assertEqual(len(cases), 5)
        for c in cases:
            rest = c.get('restPose', 'arms-down')
            self.assertEqual(scale_skeleton(c['body'], rest, 'v1'), c['bones'])
            current = {b['name']: b for b in scale_skeleton(c['body'], rest, 'v2')}
            self.assertEqual(len(current), len(c['bones']) + 4)
            for old in c['bones']:
                for key in ('head', 'tail'):
                    self.assertEqual(current[old['name']][key], old[key])
            for side in 'LR':
                self.assertEqual(current['clavicle_' + side]['tail'], current['upperArm_' + side]['head'])
                tip = current['foot_' + side + '_tip']
                for key in ('head', 'tail'):
                    self.assertEqual(current['toe_' + side][key], tip[key])

    def test_body_from_dir(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(body_from_dir(d), {'height': 1000, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': False})
            with open(os.path.join(d, 'manifest.json'), 'w', encoding='utf-8', newline='') as fh:
                json.dump({'specVersion': '0.3', 'name': 'x', 'body': {'height': 1.15, 'tail': True}}, fh)
            self.assertEqual(body_from_dir(d), {'height': 1150, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': True})

    def test_new_fighter_builds_scaled_bones(self):
        kit.reset()
        body = {'height': 1200, 'arm': 1150, 'leg': 850, 'wings': True, 'tail': True}
        obj = kit.new_fighter(body)
        want = {b['name']: b for b in scale_skeleton(body)}
        self.assertEqual(sorted(b.name for b in obj.data.bones), sorted(want))
        for b in obj.data.bones:
            for got, w in zip(b.head_local, want[b.name]['head']):
                self.assertAlmostEqual(got, w / 1000.0, places=5)
        self.assertEqual(kit.STATE['body'], body)

    def test_standard_new_fighter_has_no_optional_bones(self):
        kit.reset()
        obj = kit.new_fighter()
        self.assertNotIn('tail_1', obj.data.bones)
        self.assertEqual(len(obj.data.bones), 30 if kit.SKELETON['id'] == 'arena-humanoid-2' else 26)

    def test_rig_from_dir(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(kit.rig_from_dir(d), {'rest_pose': 'arms-down', 'profile': 'standard'})
            with open(os.path.join(d, 'manifest.json'), 'w', encoding='utf-8', newline='') as fh:
                json.dump({'specVersion': '0.3', 'name': 'x', 'visualProfile': 'showcase', 'restPose': 'a-pose'}, fh)
            self.assertEqual(kit.rig_from_dir(d), {'rest_pose': 'a-pose', 'profile': 'showcase'})

    def test_new_fighter_a_pose(self):
        kit.reset()
        obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        self.assertEqual(obj.data['arena_rest_pose'], 'a-pose')
        self.assertEqual(kit.STATE['profile'], 'showcase')
        h = obj.data.bones['hand_L'].head_local
        self.assertAlmostEqual(h.y, 0.540, places=5)
        self.assertAlmostEqual(h.z, 0.992, places=5)

    def test_a_pose_needs_showcase(self):
        kit.reset()
        with self.assertRaises(ValueError):
            kit.new_fighter(None, rest_pose='a-pose')
