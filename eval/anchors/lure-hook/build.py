# 空钩：青黑油布钓客，赤披风、斗笠、铜钩与灯笼。
# 打法：长钩诱空，当身 / 突进贴身反击。
S = kit.STANCE
W = kit.pose_with

INK = kit.material('ink', color=(0.06, 0.10, 0.12), roughness=0.72)
TEAL = kit.material('teal', color=(0.10, 0.30, 0.32), roughness=0.5)
COPPER = kit.material('copper', color=(0.72, 0.40, 0.14), metallic=0.85, roughness=0.28)
AMBER = kit.material('amber', color=(1.0, 0.55, 0.10), roughness=0.35,
                     emissive=(1.0, 0.5, 0.08), emissive_strength=6.0)
RED = kit.material('red', color=(0.70, 0.07, 0.09), roughness=0.48)
SKIN = kit.material('skin', color=(0.52, 0.40, 0.32), roughness=0.65)
BOOT = kit.material('boot', color=(0.05, 0.05, 0.05), roughness=0.55)
DARK = kit.material('dark', color=(0.03, 0.04, 0.05), roughness=0.6)

kit.set_weapon_tip('R', 0.55)
kit.set_weapon_tip('L', 0.10)

kit.add_part('pelvis', 'lathe', None,
             profile=[(0.0, -0.10), (0.18, -0.08), (0.22, 0.00), (0.15, 0.14), (0.0, 0.16)],
             segments=8, material=INK)
kit.add_part('spine', 'box', (0.24, 0.24, 0.22), offset=(0, 0, 0.10), material=TEAL)
kit.add_part('spine', 'torus', (0.15, 0.028), offset=(0, 0, 0.02), material=RED)
kit.add_part('chest', 'box', (0.22, 0.28, 0.22), offset=(0.0, 0, 0.10), material=INK)
kit.add_part('chest', 'sphere', (0.07, 0.07, 0.06), offset=(0, 0.18, 0.15), material=INK)
kit.add_part('chest', 'sphere', (0.07, 0.07, 0.06), offset=(0, -0.18, 0.15), material=INK)
kit.add_part('chest', 'box', (0.06, 0.16, 0.38), offset=(-0.08, 0.10, -0.08),
             rotation=(16, 6, 10), material=RED)
kit.add_part('chest', 'box', (0.06, 0.16, 0.38), offset=(-0.08, -0.10, -0.08),
             rotation=(16, -6, -10), material=RED)
kit.add_part('pelvis', 'sphere', (0.04, 0.04, 0.04), offset=(0.12, 0.12, 0.02), material=AMBER)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=SKIN)
kit.add_part('head', 'cone', (0.17, 0.13), offset=(0, 0, 0.22), material=DARK)
kit.add_part('head', 'cylinder', (0.17, 0.03), offset=(0, 0, 0.155), material=DARK)
kit.add_part('head', 'box', (0.03, 0.08, 0.012), offset=(0.09, 0.04, 0.11), material=DARK)
kit.add_part('head', 'box', (0.03, 0.08, 0.012), offset=(0.09, -0.04, 0.11), material=DARK)
kit.add_part('hand_L', 'sphere', (0.055, 0.055, 0.055), offset=(0.05, 0, -0.07), material=AMBER)
kit.add_part('hand_L', 'cylinder', (0.012, 0.09), offset=(0.05, 0, -0.01), material=COPPER)
kit.add_part('hand_L', 'torus', (0.04, 0.008), offset=(0.05, 0, -0.03), material=COPPER)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.05, 0.24), offset=(0, 0, -0.15), material=INK)
    kit.add_part('foreArm_' + side, 'cone', (0.07, 0.22), offset=(0, 0, -0.13),
                 rotation=(180, 0, 0), material=TEAL)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=SKIN)
    kit.add_part('thigh_' + side, 'capsule', (0.065, 0.32), offset=(0, 0, -0.21), material=INK)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=TEAL)
    kit.add_part('foot_' + side, 'box', (0.18, 0.08, 0.05), offset=(0.07, 0, -0.06), material=BOOT)
kit.add_part('weapon_R', 'cylinder', (0.015, 0.50), offset=(0.26, 0, 0),
             rotation=(0, 90, 0), material=COPPER)
kit.add_part('weapon_R', 'torus', (0.07, 0.015), offset=(0.52, 0, 0.045),
             rotation=(90, 0, 0), material=COPPER)
kit.add_part('weapon_R', 'cone', (0.018, 0.07), offset=(0.57, 0, -0.05),
             rotation=(75, 0, 0), material=COPPER)
kit.add_part('weapon_R_tip', 'sphere', (0.035, 0.035, 0.035), offset=(0, 0, 0), material=AMBER)

PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 10})
WIND_H = W(S, spine={'pitch': -15}, chest={'pitch': -6},
           upperArm_R={'pitch': -40}, foreArm_R={'pitch': 110}, head={'pitch': -8})
LURE = W(S, spine={'pitch': 14}, chest={'pitch': 10},
         upperArm_R={'pitch': 88}, foreArm_R={'pitch': 0},
         thigh_L={'pitch': 40}, shin_L={'pitch': -22})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90},
            upperArm_R={'pitch': 40}, foreArm_R={'pitch': 90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.28)}, spine={'pitch': 12},
          thigh_R={'pitch': 50}, shin_R={'pitch': 18}, foot_R={'pitch': -20},
          thigh_L={'pitch': 65}, shin_L={'pitch': -95},
          upperArm_R={'pitch': 30}, foreArm_R={'pitch': 20})
TUCK = W(S, thigh_R={'pitch': 85}, shin_R={'pitch': -100},
         thigh_L={'pitch': 50}, shin_L={'pitch': -90},
         upperArm_R={'pitch': 50}, foreArm_R={'pitch': 50})
AIRHOOK = W(S, thigh_R={'pitch': 35}, shin_R={'pitch': 8},
            upperArm_R={'pitch': 100}, foreArm_R={'pitch': 0},
            thigh_L={'pitch': 48}, shin_L={'pitch': -90})
GUARD = W(S, spine={'pitch': -6},
          upperArm_R={'pitch': 95}, foreArm_R={'pitch': 85},
          upperArm_L={'pitch': 80}, foreArm_L={'pitch': 90})
RIPOSTE = W(S, spine={'pitch': 22}, chest={'pitch': 14},
            upperArm_R={'pitch': 25}, foreArm_R={'pitch': 5},
            thigh_L={'pitch': 42}, shin_L={'pitch': -24})
RUSH = W(S, spine={'pitch': 24}, chest={'pitch': 12}, pelvis={'loc': (0.06, 0, -0.04)},
         upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0},
         thigh_L={'pitch': 55}, shin_L={'pitch': -38}, thigh_R={'pitch': -12})
PREP = W(S, pelvis={'loc': (0, 0, -0.16)},
         thigh_L={'pitch': 48}, shin_L={'pitch': -82},
         thigh_R={'pitch': 32}, shin_R={'pitch': -70},
         upperArm_R={'pitch': 25}, foreArm_R={'pitch': 70})
RISE = W(S, spine={'pitch': -8},
         upperArm_R={'pitch': 165}, foreArm_R={'pitch': 0},
         thigh_L={'pitch': 30}, shin_L={'pitch': -55})
STORM = W(S, head={'pitch': -18}, spine={'pitch': -10},
          upperArm_R={'pitch': 170}, foreArm_R={'pitch': 0},
          upperArm_L={'pitch': 150}, foreArm_L={'pitch': 10})

kit.make_action('move_5L', 31, [(1, S), (6, PULL), (12, JAB), (14, JAB), (31, S)], active=(12, 14))
kit.make_action('move_5H', 52, [(1, S), (8, WIND_H), (20, LURE), (24, LURE), (52, S)], active=(20, 24))
kit.make_action('move_2L', 36, [(1, S), (8, CHAMBER), (14, SWEEP), (16, SWEEP), (36, S)], active=(14, 16))
kit.make_action('move_j.H', 42, [(1, S), (8, TUCK), (16, AIRHOOK), (21, AIRHOOK), (42, S)], active=(16, 21))
kit.make_action('move_5SP', 50, [(1, S), (4, GUARD), (15, GUARD), (16, RIPOSTE), (20, RIPOSTE), (50, S)], active=(16, 20))
kit.make_action('move_6SP', 62, [(1, S), (8, RUSH), (22, RUSH), (26, RUSH), (62, S)], active=(22, 26))
kit.make_action('move_2SP', 52, [(1, S), (7, PREP), (15, RISE), (20, RISE), (52, S)], active=(15, 20))
kit.make_action('move_super', 70, [(1, S), (10, WIND_H), (22, LURE), (26, LURE), (70, S)], active=(22, 26))
