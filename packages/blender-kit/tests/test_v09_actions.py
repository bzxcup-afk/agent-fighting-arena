import importlib.util
import os
import shutil
import tempfile
import unittest

import arena_kit as kit


HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXAMPLE = os.path.join(HERE, 'examples', 'v09_actions.py')
SPEC = importlib.util.spec_from_file_location('arena_v09_actions', EXAMPLE)
V09 = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(V09)


class V09ActionExampleTest(unittest.TestCase):
    def tearDown(self):
        kit.reset()

    def test_three_actions_have_expected_contact_markers(self):
        actions = V09.build_v09_actions()
        self.assertEqual(set(actions), {
            'demo_straight_punch', 'demo_roundhouse_kick', 'demo_rush_heavy'})
        self.assertEqual(tuple(actions['demo_straight_punch'].frame_range), (1.0, 30.0))
        self.assertEqual(tuple(actions['demo_roundhouse_kick'].frame_range), (1.0, 46.0))
        self.assertEqual(tuple(actions['demo_rush_heavy'].frame_range), (1.0, 38.0))
        for action, active in ((actions['demo_straight_punch'], (10, 12)),
                               (actions['demo_roundhouse_kick'], (18, 21)),
                               (actions['demo_rush_heavy'], (14, 16))):
            self.assertEqual(kit.check_action(action, active=active), [])

    def test_motion_report_covers_feet_jumps_and_loop(self):
        actions = V09.build_v09_actions()
        obj = kit.armature()
        spans = {
            'demo_straight_punch': {'L': (1, 30)},
            'demo_roundhouse_kick': {'L': (1, 13)},
            'demo_rush_heavy': {'L': (1, 38)},
        }
        for name, span in spans.items():
            report = kit.inspect_action_motion(obj, actions[name], support_spans=span)
            self.assertEqual(report['frames'][0], 1)
            self.assertEqual(report['joint_jumps'], [])
            self.assertAlmostEqual(report['first_last_error'], 0.0, places=5)
            self.assertLess(report['foot_drift']['L'], .02)

    def test_export_check_keeps_action_markers(self):
        out = tempfile.mkdtemp(prefix='arena-v09-actions-')
        try:
            meta = V09.export_v09_actions(out)
            self.assertEqual(meta['fps'], 60)
            self.assertEqual(meta['actions']['demo_straight_punch']['markers'],
                             {'active_end': 12, 'active_start': 10,
                              'lock_L_start': 1, 'lock_L_end': 30,
                              'lock_R_start': 1, 'lock_R_end': 30})
            self.assertEqual(meta['actions']['demo_roundhouse_kick']['markers'],
                             {'active_end': 21, 'active_start': 18,
                              'lock_L_start': 1, 'lock_L_end': 46})
            self.assertEqual(meta['actions']['demo_rush_heavy']['markers'],
                             {'active_end': 16, 'active_start': 14,
                              'lock_L_start': 1, 'lock_L_end': 38})
            self.assertGreater(os.path.getsize(os.path.join(out, 'fighter.glb')), 1000)
        finally:
            shutil.rmtree(out, ignore_errors=True)

    def test_export_check_reports_missing_marker(self):
        kit.reset()
        kit.new_fighter()
        action = kit.make_action('bad_demo', 10, [(1, {}), (10, {})])
        self.assertTrue(kit.check_action(action, active=(4, 6)))

    def test_mirror_check_is_geometric_for_stance(self):
        kit.reset()
        obj = kit.new_fighter()
        result = kit.check_mirror_pose(obj, kit.STANCE)
        self.assertTrue(result['ok'], result)
        self.assertLess(result['max_error'], 1e-4)
