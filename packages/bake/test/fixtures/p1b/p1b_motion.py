"""在空场景导出首批对照样板。blender -b --factory-startup --python-exit-code 1 --python p1b_motion.py -- <临时目录>"""
import os
import sys
from pathlib import Path

if __name__ == '__main__':
    os.environ['ARENA_SKELETON'] = 'arena-humanoid-2'
    sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'blender-kit'))

import arena_kit as kit


def punch(stance, shoulder):
    wind = kit.anticipation(stance, distance=.045, crouch=.025, twist=-18, lean=-4)
    wind = kit.pose_from(wind, upperArm_R={'pitch': 28, 'yaw': -16}, foreArm_R=118)
    strike = kit.torso_twist(kit.weight_shift(stance, 'L', .035), 22, lean=5)
    strike = kit.pose_from(strike, upperArm_R={'pitch': 76, 'yaw': -32 if shoulder else -22}, foreArm_R=8,
                           hand_R={'pitch': -4})
    if shoulder:
        strike = kit.pose_from(strike, clavicle_R={'yaw': 10, 'pitch': 5})
    follow = kit.follow_through(strike, 'R', 10, lean=2)
    keys = [(1, stance, 'ease_in')]
    keys += kit.power_chain(wind, strike, start_frame=4, arrive=10, active=(10, 12))
    keys += [(12, strike, 'constant'), (16, follow, 'ease_out'),
             (22, kit.recover_pose(follow, stance, .35), 'ease_out'), (30, stance)]
    return kit.make_action('demo_shoulder' if shoulder else 'demo_chain', 30, keys,
                           active=(10, 12), lock={'L': (1, 30), 'R': (1, 30)})


def mannequin():
    kit.reset()
    obj = kit.new_fighter()
    kit.use_default_body(split_shoes=True)
    # 用小关节球连接测试人偶的分段几何体，便于判断屈膝和送肩。
    joint = kit.material('demo_joint', color=(.12, .22, .32))
    for side in 'LR':
        for part, radius in [('foot', .05), ('shin', .057), ('upperArm', .064),
                             ('foreArm', .046), ('hand', .046)]:
            bone = part + '_' + side
            kit.make_part(bone, 'sphere', (radius,) * 3, material=joint, name='joint_' + bone)
    return obj


def build():
    obj = mannequin()
    from v09_actions import _punch
    _punch(kit.STANCE)
    for shoulder in (False, True):
        action = punch(kit.STANCE, shoulder)
        kit.assert_action_motion(obj, action, {'L': (1, 30), 'R': (1, 30)}, loop=True)
    stance = kit.legs(kit.STANCE, l=(.12, .1), r=(-.12, .1))
    support = {'L_toe': (1, 4), 'R_toe': (1, 4)}
    jump = kit.make_action('jump', 32, kit.jump_keys(stance, 32), lock=support)
    kit.assert_action_motion(obj, jump, support)
    land_support = {'L_toe': (1, 3), 'R_toe': (1, 3)}
    landing = kit.make_action('landing', 3, kit.landing_keys(stance), lock=land_support)
    kit.assert_action_motion(obj, landing, land_support)
    style = kit.stance_profile(crouch=.09, lean=0, guard='medium')
    walk = kit.make_action('walk_f', 30, kit.walk_keys(style, length=30))
    spans = kit.walk_lock_spans(30)
    for side, (a, b) in spans.items():
        walk.pose_markers.new('lock_' + side + '_start').frame = a
        walk.pose_markers.new('lock_' + side + '_end').frame = b
    report = kit.inspect_action_motion(obj, walk, spans, root_step=.04)
    print('P1B_WALK', report['foot_drift'], 'seam', max(report['seam_velocity_delta'].values()))
    assert max(report['foot_drift'].values()) <= .02


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'blender-kit' / 'examples'))
    build()
    kit.export(sys.argv[sys.argv.index('--') + 1])
    print('P1B_OK')
