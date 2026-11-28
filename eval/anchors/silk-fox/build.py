# 丝影狐：紫黑绒袍、狐面、金铃红扇。诱空后当身或突进反击。
S = kit.STANCE
W = kit.pose_with

INK = kit.material('ink', color=(0.06, 0.05, 0.09), roughness=0.52)
SILK = kit.material('silk', color=(0.18, 0.14, 0.28), roughness=0.32, metallic=0.08)
LINING = kit.material('lining', color=(0.68, 0.11, 0.12), roughness=0.38)
SASH = kit.material('sash', color=(0.74, 0.13, 0.10), roughness=0.42)
CREAM = kit.material('cream', color=(0.94, 0.89, 0.76), roughness=0.52)
RED = kit.material('mark', color=(0.72, 0.07, 0.07), roughness=0.38)
GOLD = kit.material('gold', color=(0.80, 0.58, 0.16), metallic=0.88, roughness=0.22)
FUR = kit.material('fur', color=(0.66, 0.34, 0.12), roughness=0.82)
WHITE = kit.material('white', color=(0.94, 0.92, 0.88), roughness=0.68)
SKIN = kit.material('skin', color=(0.58, 0.40, 0.32), roughness=0.58)
DARK = kit.material('dark', color=(0.04, 0.03, 0.05), roughness=0.48)
HAIR = kit.material('hair', color=(0.08, 0.06, 0.07), roughness=0.55)

kit.add_part('pelvis', 'lathe', None, profile=[
    (0.00, 0.11), (0.14, 0.09), (0.17, 0.00),
    (0.22, -0.18), (0.25, -0.36), (0.20, -0.44), (0.00, -0.46)
], segments=10, material=INK)
kit.add_part('spine', 'box', (0.22, 0.18, 0.22), offset=(0, 0, 0.10), material=SILK)
kit.add_part('spine', 'torus', (0.135, 0.03), offset=(0, 0, 0.01), material=SASH)
kit.add_part('chest', 'box', (0.24, 0.22, 0.20), offset=(0, 0, 0.10), material=SILK)
kit.add_part('chest', 'box', (0.05, 0.07, 0.14), offset=(0.12, 0, 0.10), material=LINING)
kit.add_part('chest', 'box', (0.12, 0.30, 0.055), offset=(0.01, 0, 0.16), material=INK)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('neck', 'cylinder', (0.07, 0.05), offset=(0, 0, 0.0), material=INK)

kit.add_part('head', 'sphere', (0.10, 0.10, 0.08), offset=(-0.03, 0, 0.08), material=HAIR)
kit.add_part('head', 'sphere', (0.10, 0.092, 0.11), offset=(0.028, 0, 0.10), material=CREAM)
kit.add_part('head', 'box', (0.11, 0.062, 0.05), offset=(0.12, 0, 0.068), material=CREAM)
kit.add_part('head', 'sphere', (0.02, 0.02, 0.016), offset=(0.17, 0, 0.052), material=DARK)
kit.add_part('head', 'cone', (0.058, 0.14), offset=(0.0, 0.08, 0.17), rotation=(0, 0, 32), material=FUR)
kit.add_part('head', 'cone', (0.058, 0.14), offset=(0.0, -0.08, 0.17), rotation=(0, 0, -32), material=FUR)
kit.add_part('head', 'cone', (0.03, 0.08), offset=(0.0, 0.08, 0.20), rotation=(0, 0, 32), material=WHITE)
kit.add_part('head', 'cone', (0.03, 0.08), offset=(0.0, -0.08, 0.20), rotation=(0, 0, -32), material=WHITE)
kit.add_part('head', 'sphere', (0.017, 0.019, 0.015), offset=(0.105, 0.034, 0.118), material=DARK)
kit.add_part('head', 'sphere', (0.017, 0.019, 0.015), offset=(0.105, -0.034, 0.118), material=DARK)
kit.add_part('head', 'box', (0.012, 0.02, 0.045), offset=(0.102, 0.04, 0.088), material=RED)
kit.add_part('head', 'box', (0.012, 0.02, 0.045), offset=(0.102, -0.04, 0.088), material=RED)

kit.add_part('spine', 'sphere', (0.028, 0.028, 0.028), offset=(0.13, 0.07, -0.01), material=GOLD)
kit.add_part('spine', 'sphere', (0.028, 0.028, 0.028), offset=(0.13, -0.07, -0.01), material=GOLD)

kit.add_part('pelvis', 'capsule', (0.065, 0.46), offset=(-0.20, 0.03, 0.06), rotation=(8, 68, 4), material=FUR)
kit.add_part('pelvis', 'sphere', (0.055, 0.055, 0.055), offset=(-0.34, 0.05, 0.10), material=WHITE)

for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.054, 0.26), offset=(0, 0, -0.15), material=SILK)
    kit.add_part('foreArm_' + side, 'cone', (0.092, 0.27), offset=(0, 0, -0.13), rotation=(180, 0, 0), material=INK)
    kit.add_part('foreArm_' + side, 'cone', (0.055, 0.18), offset=(0, 0, -0.10), rotation=(180, 0, 0), material=LINING)
    kit.add_part('hand_' + side, 'sphere', (0.042, 0.032, 0.05), offset=(0, 0, -0.04), material=CREAM)
    kit.add_part('thigh_' + side, 'capsule', (0.064, 0.34), offset=(0, 0, -0.21), material=INK)
    kit.add_part('shin_' + side, 'capsule', (0.05, 0.38), offset=(0, 0, -0.21), material=WHITE)
    kit.add_part('foot_' + side, 'box', (0.17, 0.07, 0.045), offset=(0.065, 0, -0.05), material=DARK)

kit.set_weapon_tip('R', 0.30)
kit.add_part('weapon_R', 'box', (0.24, 0.13, 0.014), offset=(0.13, 0, 0.0), material=SASH)
kit.add_part('weapon_R', 'box', (0.22, 0.018, 0.02), offset=(0.12, 0.05, 0.0), material=GOLD)
kit.add_part('weapon_R', 'box', (0.22, 0.018, 0.02), offset=(0.12, -0.05, 0.0), material=GOLD)
kit.add_part('weapon_R', 'box', (0.22, 0.016, 0.018), offset=(0.12, 0.0, 0.0), material=GOLD)

# 招式姿势
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 88}, foreArm_R={'pitch': 8}, spine={'pitch': 6})
CHAMBER_H = W(S, spine={'pitch': -12}, thigh_R={'pitch': 100}, shin_R={'pitch': -115},
              foot_R={'pitch': 10}, thigh_L={'pitch': 20}, shin_L={'pitch': -25},
              upperArm_R={'pitch': -25}, foreArm_R={'pitch': 90})
KICK = W(S, spine={'pitch': 8}, chest={'pitch': 6},
         thigh_R={'pitch': 85}, shin_R={'pitch': 5}, foot_R={'pitch': -10},
         thigh_L={'pitch': 25}, shin_L={'pitch': -30},
         upperArm_R={'pitch': -20}, foreArm_R={'pitch': 90},
         upperArm_L={'pitch': 40}, foreArm_L={'pitch': 80})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
TUCK = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 55}, shin_L={'pitch': -95})
AIRKICK = W(S, thigh_R={'pitch': 75}, shin_R={'pitch': 8}, thigh_L={'pitch': 40}, shin_L={'pitch': -100},
            spine={'pitch': 10})
OPEN = W(S, spine={'pitch': -8}, chest={'pitch': -6}, head={'pitch': 8},
         upperArm_R={'pitch': -40}, foreArm_R={'pitch': 20},
         upperArm_L={'pitch': -35}, foreArm_L={'pitch': 25})
CLAW = W(S, spine={'pitch': 18}, chest={'pitch': 12},
         upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': -25}, foreArm_L={'pitch': 90})
CROUCH_P = W(S, pelvis={'loc': (0, 0, -0.14)}, spine={'pitch': 18},
             thigh_L={'pitch': 50}, shin_L={'pitch': -85},
             thigh_R={'pitch': 40}, shin_R={'pitch': -75},
             upperArm_R={'pitch': -50}, foreArm_R={'pitch': 70},
             upperArm_L={'pitch': -45}, foreArm_L={'pitch': 65})
POUNCE = W(S, spine={'pitch': 22}, chest={'pitch': 14},
           upperArm_R={'pitch': 100}, foreArm_R={'pitch': 0},
           upperArm_L={'pitch': 90}, foreArm_L={'pitch': 8},
           thigh_L={'pitch': 55}, shin_L={'pitch': -40},
           thigh_R={'pitch': 22}, shin_R={'pitch': -18})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 70})
RISE = W(S, spine={'pitch': -6}, upperArm_R={'pitch': 165}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': 40}, foreArm_L={'pitch': 90},
         thigh_L={'pitch': 30}, shin_L={'pitch': -50})
SUPER_W = W(S, pelvis={'loc': (0, 0, -0.12)}, spine={'pitch': -10},
            upperArm_R={'pitch': -55}, foreArm_R={'pitch': 80},
            upperArm_L={'pitch': -50}, foreArm_L={'pitch': 75},
            thigh_L={'pitch': 40}, shin_L={'pitch': -70})
SUPER_H = W(S, spine={'pitch': 16}, chest={'pitch': 12}, head={'pitch': -10},
            upperArm_R={'pitch': 110}, foreArm_R={'pitch': 0},
            upperArm_L={'pitch': 105}, foreArm_L={'pitch': 0},
            thigh_L={'pitch': 50}, shin_L={'pitch': -30},
            thigh_R={'pitch': 20}, shin_R={'pitch': -15})
WINP = W(S, upperArm_R={'pitch': 150}, foreArm_R={'pitch': 20},
         upperArm_L={'pitch': -30}, foreArm_L={'pitch': 40},
         head={'yaw': -12, 'pitch': -8},
         thigh_L={'pitch': 35}, shin_L={'pitch': -70})

# 招式动作：前摇 = active 起帧 - 1
kit.make_action('move_5L', 32, [(1, S), (6, PULL), (11, JAB), (13, JAB), (32, S)], active=(11, 13))
kit.make_action('move_5H', 50, [(1, S), (8, CHAMBER_H), (18, CHAMBER_H), (19, KICK), (23, KICK), (50, S)], active=(19, 23))
kit.make_action('move_2L', 36, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (36, S)], active=(13, 15))
kit.make_action('move_j.H', 42, [(1, S), (7, TUCK), (14, AIRKICK), (18, AIRKICK), (42, S)], active=(14, 18))
kit.make_action('move_5SP', 48, [(1, S), (3, OPEN), (14, OPEN), (15, CLAW), (18, CLAW), (48, S)], active=(15, 18))
kit.make_action('move_6SP', 52, [(1, S), (8, CROUCH_P), (17, CROUCH_P), (18, POUNCE), (22, POUNCE), (52, S)], active=(18, 22))
kit.make_action('move_2SP', 50, [(1, S), (6, PREP), (12, RISE), (17, RISE), (50, S)], active=(12, 17))
kit.make_action('move_super', 72, [(1, S), (10, SUPER_W), (22, SUPER_W), (23, SUPER_H), (29, SUPER_H), (72, S)], active=(23, 29))

kit.make_action('idle', 80, [
    (1, S),
    (20, W(S, chest={'pitch': 4}, spine={'yaw': 6})),
    (40, W(S, chest={'pitch': -2}, spine={'yaw': -5})),
    (60, W(S, chest={'pitch': 3}, spine={'yaw': 4})),
    (80, S),
])
kit.make_action('win', 70, [(1, S), (18, WINP), (70, WINP)])
