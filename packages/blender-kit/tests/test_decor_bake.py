import unittest

import bpy
from mathutils import Quaternion
import arena_kit as kit

HAIR = [(-0.05, 0.0, 1.70), (-0.12, 0.0, 1.55), (-0.15, 0.0, 1.40), (-0.16, 0.0, 1.25)]
STILL = [(1, {}), (40, {})]
MOVE = [(1, {}), (10, {'pelvis': {'loc': (0.25, 0.0, 0.0)}}, 'linear'), (40, {'pelvis': {'loc': (0.25, 0.0, 0.0)}})]


def setup(actions):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
    kit.add_decor_chain('hair', 'head', HAIR)
    for name, length, keys in actions:
        kit.make_action(name, length, keys)
    return obj


def sample(obj, act, frame, bone='decor_hair_3'):
    obj.animation_data.action = bpy.data.actions[act]
    bpy.context.scene.frame_set(frame)
    pb = obj.pose.bones[bone]
    q, tail = pb.rotation_quaternion.copy(), pb.tail.copy()
    obj.animation_data.action = None
    return q, tail


SKIRT = [(0.12, 0.10, 1.08), (0.17, 0.10, 0.74), (0.20, 0.10, 0.40), (0.22, 0.10, 0.04)]  # 根在腰上，垂到地面


def skirt_setup(keys, length=30):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
    kit.add_decor_chain('skirt', 'pelvis', SKIRT, stiffness=60.0, damping=10.0)
    kit.make_action('move', length, keys)
    kit.bake_decor_physics()
    obj.animation_data.action = bpy.data.actions['move']
    return obj


def skirt_points(obj, frame):
    bpy.context.scene.frame_set(frame)
    pbs = [obj.pose.bones['decor_skirt_%d' % k] for k in (1, 2, 3)]
    return [pbs[0].head.copy()] + [pb.tail.copy() for pb in pbs]


class DecorBakeTest(unittest.TestCase):
    def test_skirt_is_pushed_off_raised_thigh(self):
        from arena_kit.decor_physics import _seg_dist
        lift = {'thigh_L': {'pitch': 70}, 'shin_L': {'pitch': -60}}
        obj = skirt_setup([(1, {}), (8, lift, 'linear'), (30, lift)])
        thigh = obj.pose.bones['thigh_L']
        for frame in (8, 15, 30):
            pts = skirt_points(obj, frame)
            gap = min(_seg_dist(a, b, thigh.head, thigh.tail) for a, b in zip(pts, pts[1:]))
            self.assertGreater(gap, 0.085 - 0.004, frame)

    def test_skirt_tents_over_knee_instead_of_parting(self):
        import math
        from arena_kit.decor_physics import _seg_dist
        kit.reset()
        obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        # 大腿内侧偏前的一列（方位角约 20°），膝盖顶上来时应向外被顶起，而不是被拨到侧面让裙子裂开
        side = [(0.12, 0.05, 1.08), (0.17, 0.065, 0.74), (0.21, 0.075, 0.40), (0.23, 0.08, 0.04)]
        kit.add_decor_chain('skirt', 'pelvis', side, stiffness=60.0, damping=10.0)
        lift = {'thigh_L': {'pitch': 70}, 'shin_L': {'pitch': -60}}
        kit.make_action('move', 30, [(1, {}), (8, lift, 'linear'), (30, lift)])
        kit.bake_decor_physics()
        obj.animation_data.action = bpy.data.actions['move']
        pts = skirt_points(obj, 30)
        center = obj.pose.bones['pelvis'].head
        thigh = obj.pose.bones['thigh_L']
        self.assertGreater(min(_seg_dist(a, b, thigh.head, thigh.tail) for a, b in zip(pts, pts[1:])), 0.08)
        az = lambda p: math.degrees(math.atan2(p.y - center.y, p.x - center.x))
        rest_az = math.degrees(math.atan2(side[2][1], side[2][0]))
        self.assertLess(abs(az(pts[2]) - rest_az), 12.0)

    def test_skirt_stays_above_floor(self):
        squat = {'pelvis': {'loc': (0.0, 0.0, -0.30)}}
        obj = skirt_setup([(1, {}), (6, squat, 'linear'), (30, squat)])
        for frame in (6, 12, 30):
            self.assertGreaterEqual(min(p.z for p in skirt_points(obj, frame)), 0.01 - 1e-4, frame)

    def test_skirt_does_not_flip_up_when_rising_from_floor(self):
        # 起身动作从坐地开始：初始刚性姿态里裙摆深埋地下，地面纠正不能变成向上的速度把裙子弹成伞
        sit = {'pelvis': {'loc': (0.0, 0.0, -0.75)}}
        obj = skirt_setup([(1, sit), (4, sit), (12, {}, 'ease_out'), (30, {})])
        for frame in range(1, 31):
            pts = skirt_points(obj, frame)
            self.assertLess(pts[-1].z, pts[0].z + 0.05, frame)
        self.assertLess(skirt_points(obj, 30)[-1].z, 0.25)


    def test_still_action_stays_at_rest(self):
        obj = setup([('still', 40, STILL)])
        self.assertEqual(kit.bake_decor_physics(), 1)
        for f in (1, 20, 40):
            q, _ = sample(obj, 'still', f)
            self.assertLess(q.rotation_difference(Quaternion()).angle, 1e-4)

    def test_tip_lags_behind_motion(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        _, tip = sample(obj, 'move', 8)
        obj.animation_data.action = bpy.data.actions['move']
        bpy.context.scene.frame_set(8)
        shift = obj.pose.bones['pelvis'].head.x - obj.data.bones['pelvis'].head_local.x
        obj.animation_data.action = None
        self.assertLess(tip.x, HAIR[-1][0] + shift - 0.005)  # 向前移动时发梢落在后面

    def test_deterministic(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        a = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        b = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        self.assertEqual(a, b)

    def test_loop_seam(self):
        sway = [(1, {'chest': {'yaw': -20}}), (16, {'chest': {'yaw': 20}}), (31, {'chest': {'yaw': -20}})]
        obj = setup([('idle', 31, sway)])
        kit.bake_decor_physics()
        q1, _ = sample(obj, 'idle', 1)
        q2, _ = sample(obj, 'idle', 31)
        self.assertGreater(abs(q1.dot(q2)), 0.999999)  # 首尾姿势一致，允许四元数符号相反

    def test_export_bakes_automatically(self):
        setup([('move', 40, MOVE)])
        import tempfile
        kit.export(tempfile.mkdtemp())
        fcs = [fc.data_path for fc in kit.pose._fcurves(bpy.data.actions['move'])]
        self.assertTrue(any('decor_hair_3' in p and 'rotation_quaternion' in p for p in fcs))
