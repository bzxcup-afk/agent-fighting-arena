"""第二批样板。独立 Blender 进程运行，-- 后指定输出目录。"""
import os
import sys
from pathlib import Path

if __name__ == '__main__':
    os.environ['ARENA_SKELETON'] = 'arena-humanoid-2'
    sys.path[:0] = [str(Path(__file__).resolve().parents[4] / 'blender-kit'), str(Path(__file__).resolve().parent)]

import arena_kit as kit
from p1b_motion import mannequin


def profiles():
    # 示例参数供作者自由组合，base 可以直接替换成角色已有的护手姿势。
    return {
        'boxer': kit.stance_profile(width=.48, crouch=.14, lean=14, guard='high',
                                    bounce=.025, tempo=1.25),
        'kicker': kit.stance_profile(width=.26, crouch=.04, lean=-4, guard='medium',
                                     lead='R', bounce=.012, tempo=1),
        'sway': kit.stance_profile(width=.56, crouch=.11, lean=4, guard='low',
                                   bounce=.055, tempo=.85),
    }


def roundhouse(stance):
    load = kit.anticipation(stance, distance=.035, crouch=.07, twist=-18)
    chamber = kit.pose_from(stance, pelvis={'loc': (.035, .07, -.075), 'yaw': 12},
                            thigh_R={'pitch': 72, 'yaw': -28, 'roll': -34}, shin_R=-122,
                            foot_R=-18, foot_L={'yaw': 22}, toe_L=14,
                            upperArm_L=62, foreArm_L=90, upperArm_R=-20, foreArm_R=58)
    strike = kit.pose_from(chamber, pelvis={'loc': (.07, .075, -.055), 'yaw': 48},
                           thigh_R={'pitch': 99, 'yaw': -48, 'roll': -34},
                           shin_R=-10, foot_R=-30, foot_L={'yaw': 62}, toe_L=28,
                           spine={'pitch': -13, 'yaw': -22}, chest={'yaw': -12},
                           upperArm_R=-44, foreArm_R=35, head={'yaw': -14})
    follow = kit.pose_from(strike, pelvis={'yaw': 58}, shin_R=-32,
                           thigh_R={'yaw': -38}, foot_L={'yaw': 70}, toe_L=24)
    keys = [(1, stance, 'ease_in'), (6, load, 'ease_out')]
    # foot_tip 的原点在跖球。以 foot 收尾才能让攻击点在首个有效帧到位。
    chain = kit.power_chain(chamber, strike, kit.KICK_CHAIN_R[:-1], start_frame=11, arrive=18, active=18)
    # 抬膝后逐渐展开，避免短前摇将转髋挤到一帧内。
    keys += [chain[0], (13, kit.recover_pose(chamber, chain[1][1], .48), 'linear'), *chain[1:]]
    keys += [(21, strike, 'ease_out'), (25, follow, 'ease_in'), (31, chamber, 'ease_out'),
             (39, load, 'ease_out'), (46, stance)]
    return kit.make_action('demo_pivot', 46, keys, active=(18, 21), lock={'L_toe': (1, 46)})


def rush(stance):
    stance = kit.legs(kit.pose_from(stance, pelvis={'loc': (0, 0, -.09)}), l=(.30, .1), r=(-.26, .1))
    wind = kit.anticipation(stance, distance=.075, crouch=.09, twist=-24, lean=-6)
    wind = kit.pose_from(wind, upperArm_R=12, foreArm_R=126, clavicle_R={'yaw': -8})
    impact = kit.torso_twist(stance, 27, lean=13)
    impact = kit.pose_from(impact, pelvis={'loc': (.15, .01, -.112)},
                           upperArm_R={'pitch': 92, 'yaw': -39}, foreArm_R=7,
                           clavicle_R={'pitch': 6, 'yaw': 12}, hand_R=-4,
                           upperArm_L=-26, foreArm_L=96, toe_R=32)
    follow = kit.pose_from(kit.follow_through(impact, 'R', 9, lean=3),
                           foreArm_R=28, toe_R=25)
    keys = [(1, stance, 'ease_in')]
    keys += kit.power_chain(wind, impact, start_frame=7, arrive=14, active=14)
    keys += [(16, impact, 'ease_out'), (20, follow, 'ease_in')]
    keys += kit.power_chain(follow, stance, start_frame=23, arrive=38, reverse=True)
    return kit.make_action('demo_drive', 38, keys, active=(14, 16),
                           lock={'L_toe': (1, 38), 'R_toe': (1, 38)})


def build():
    obj = mannequin()
    stance = kit.legs(kit.STANCE, l=(.15, .1), r=(-.15, .1))
    for action, span in [(roundhouse(stance), {'L_toe': (1, 46)}),
                         (rush(stance), {'L_toe': (1, 38), 'R_toe': (1, 38)})]:
        report = kit.assert_action_motion(obj, action, span, loop=True)
        print(action.name, report['foot_drift'])
    for name, style in profiles().items():
        for mode, keys in [('idle', kit.idle_keys(style)), ('walk_f', kit.walk_keys(style)),
                           ('walk_b', kit.walk_keys(style, forward=False)),
                           ('block_stand', kit.block_keys(style)),
                           ('block_crouch', kit.block_keys(style, crouch=True))]:
            length = keys[-1][0]
            clip = mode if name == 'boxer' else name + '_' + mode
            action = kit.make_action(clip, length, keys)
            step = {'walk_f': .04, 'walk_b': -.032}.get(mode, 0)
            spans = kit.walk_lock_spans(length, style['lead']) if step else {'L': (1, length), 'R': (1, length)}
            report = kit.inspect_action_motion(obj, action, spans, root_step=step)
            assert not report['joint_jumps'] and max(report['foot_drift'].values()) < .02, report
            print(clip, report['foot_drift'])


if __name__ == '__main__':
    build()
    kit.export(sys.argv[sys.argv.index('--') + 1])
    print('P1B_STYLES_OK')
