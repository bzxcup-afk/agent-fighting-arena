# 诱灯蛾：蓝紫甲壳蛾人，左手诱灯、右手镰爪。诱对手挥空后贴身反击。
S = kit.STANCE
W = kit.pose_with

CHITIN = kit.material('chitin', color=(0.09, 0.06, 0.16), roughness=0.52, metallic=0.18)
CHITIN2 = kit.material('chitin2', color=(0.14, 0.09, 0.22), roughness=0.48, metallic=0.12)
DUST = kit.material('dust', color=(0.82, 0.74, 0.56), roughness=0.82)
WINGM = kit.material('wing', color=(0.18, 0.10, 0.28), roughness=0.62, metallic=0.08)
WING2 = kit.material('wing2', color=(0.28, 0.14, 0.38), roughness=0.55)
AMBER = kit.material('amber', color=(1.0, 0.55, 0.10), roughness=0.22,
                     emissive=(1.0, 0.42, 0.04), emissive_strength=5.0)
GLOW = kit.material('glow', color=(1.0, 0.78, 0.28), roughness=0.18,
                    emissive=(1.0, 0.65, 0.12), emissive_strength=8.0)
CLAW = kit.material('claw', color=(0.62, 0.52, 0.36), roughness=0.32, metallic=0.45)
INK = kit.material('ink', color=(0.04, 0.03, 0.07), roughness=0.38)
BRASS = kit.material('brass', color=(0.68, 0.46, 0.16), roughness=0.35, metallic=0.85)
PALE = kit.material('pale', color=(0.88, 0.82, 0.68), roughness=0.55)

# --- 躯干 ---
kit.add_part('pelvis', 'lathe', None, profile=[
    (0.0, -0.10), (0.12, -0.08), (0.17, -0.02), (0.18, 0.06), (0.14, 0.14), (0.0, 0.16)
], segments=12, material=CHITIN)
kit.add_part('pelvis', 'torus', (0.155, 0.016), offset=(0, 0, 0.04), material=DUST)
kit.add_part('pelvis', 'torus', (0.165, 0.012), offset=(0, 0, -0.02), material=INK)
kit.add_part('pelvis', 'torus', (0.14, 0.012), offset=(0, 0, 0.10), material=INK)
kit.add_part('spine', 'box', (0.16, 0.15, 0.18), offset=(0, 0, 0.09), material=CHITIN2)
kit.add_part('spine', 'torus', (0.11, 0.014), offset=(0, 0, 0.02), material=AMBER)
kit.add_part('chest', 'sphere', (0.14, 0.13, 0.12), offset=(0, 0, 0.08), material=CHITIN2)
kit.add_part('chest', 'box', (0.05, 0.18, 0.03), offset=(0.08, 0, 0.09), material=DUST)
kit.add_part('chest', 'sphere', (0.045, 0.038, 0.038), offset=(-0.03, 0.11, 0.10), material=CHITIN)
kit.add_part('chest', 'sphere', (0.045, 0.038, 0.038), offset=(-0.03, -0.11, 0.10), material=CHITIN)

# --- 头 ---
kit.add_part('neck', 'cylinder', (0.042, 0.09), offset=(0, 0, 0.05), material=CHITIN)
kit.add_part('neck', 'torus', (0.07, 0.022), offset=(0, 0, 0.02), material=DUST)
kit.add_part('neck', 'torus', (0.08, 0.014), offset=(0, 0, 0.00), material=PALE)
kit.add_part('head', 'sphere', (0.10, 0.092, 0.11), offset=(0, 0, 0.10), material=CHITIN)
kit.add_part('head', 'sphere', (0.046, 0.036, 0.05), offset=(0.075, 0.065, 0.10), material=AMBER)
kit.add_part('head', 'sphere', (0.046, 0.036, 0.05), offset=(0.075, -0.065, 0.10), material=AMBER)
kit.add_part('head', 'cone', (0.065, 0.08), offset=(0, 0, 0.19), material=DUST)
kit.add_part('head', 'capsule', (0.011, 0.22), offset=(-0.01, 0.06, 0.22), rotation=(26, 0, 14), material=PALE)
kit.add_part('head', 'capsule', (0.011, 0.22), offset=(-0.01, -0.06, 0.22), rotation=(-26, 0, 14), material=PALE)
kit.add_part('head', 'capsule', (0.01, 0.06), offset=(0.085, 0.028, 0.04), rotation=(0, 70, 16), material=PALE)
kit.add_part('head', 'capsule', (0.01, 0.06), offset=(0.085, -0.028, 0.04), rotation=(0, 70, -16), material=PALE)

# --- 四肢 ---
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.044, 0.28), offset=(0, 0, -0.15), material=CHITIN2)
    kit.add_part('foreArm_' + side, 'capsule', (0.038, 0.24), offset=(0, 0, -0.13), material=CHITIN)
    kit.add_part('hand_' + side, 'sphere', (0.046, 0.036, 0.05), offset=(0, 0, -0.04), material=CHITIN2)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.36), offset=(0, 0, -0.21), material=CHITIN2)
    kit.add_part('shin_' + side, 'capsule', (0.044, 0.38), offset=(0, 0, -0.21), material=CHITIN)
    kit.add_part('foot_' + side, 'box', (0.15, 0.06, 0.038), offset=(0.04, 0, -0.05), material=INK)
    kit.add_part('upperArm_' + side, 'torus', (0.05, 0.01), offset=(0, 0, -0.06), material=DUST)
    kit.add_part('thigh_' + side, 'torus', (0.065, 0.011), offset=(0, 0, -0.08), material=DUST)

# --- 翅（收进包围盒） ---
WING_PROF = [
    (0.00, 0.00), (-0.03, 0.12), (-0.08, 0.24), (-0.16, 0.30),
    (-0.24, 0.22), (-0.26, 0.08), (-0.14, -0.02), (-0.04, -0.02)
]
kit.add_part('chest', 'extrude', None, profile=WING_PROF, depth=0.02,
             offset=(-0.03, 0.09, 0.08), rotation=(14, 6, 10), material=WINGM, name='wing_L')
kit.add_part('chest', 'extrude', None, profile=WING_PROF, depth=0.02,
             offset=(-0.03, -0.09, 0.08), rotation=(-14, 6, -10), material=WINGM, name='wing_R')
HIND = [
    (0.00, 0.00), (-0.02, 0.10), (-0.08, 0.16), (-0.16, 0.16),
    (-0.20, 0.06), (-0.12, -0.03), (-0.04, -0.03)
]
kit.add_part('spine', 'extrude', None, profile=HIND, depth=0.016,
             offset=(-0.04, 0.07, 0.02), rotation=(16, 0, 4), material=WING2, name='hind_L')
kit.add_part('spine', 'extrude', None, profile=HIND, depth=0.016,
             offset=(-0.04, -0.07, 0.02), rotation=(-16, 0, -4), material=WING2, name='hind_R')
kit.add_part('chest', 'sphere', (0.028, 0.024, 0.009), offset=(-0.18, 0.13, 0.20), material=AMBER, name='spot_L')
kit.add_part('chest', 'sphere', (0.028, 0.024, 0.009), offset=(-0.18, -0.13, 0.20), material=AMBER, name='spot_R')
kit.add_part('chest', 'sphere', (0.014, 0.012, 0.007), offset=(-0.18, 0.13, 0.20), material=INK, name='spot_Lp')
kit.add_part('chest', 'sphere', (0.014, 0.012, 0.007), offset=(-0.18, -0.13, 0.20), material=INK, name='spot_Rp')

# --- 左手诱灯 ---
kit.set_weapon_tip('L', 0.24)
kit.add_part('weapon_L', 'cylinder', (0.011, 0.14), offset=(0.08, 0, 0), rotation=(0, 90, 0), material=BRASS, name='pole_L')
kit.add_part('weapon_L', 'torus', (0.038, 0.009), offset=(0.16, 0, 0), rotation=(0, 90, 0), material=BRASS, name='ring_L')
kit.add_part('weapon_L', 'sphere', (0.048, 0.048, 0.058), offset=(0.22, 0, 0), material=GLOW, name='lamp')
kit.add_part('weapon_L', 'sphere', (0.024, 0.024, 0.03), offset=(0.22, 0, 0), material=AMBER, name='flame')
kit.add_part('weapon_L', 'cone', (0.042, 0.03), offset=(0.22, 0, 0.04), material=BRASS, name='lamp_cap')

# --- 右手镰爪 ---
kit.set_weapon_tip('R', 0.22)
kit.add_part('weapon_R', 'cone', (0.03, 0.16), offset=(0.09, 0, 0), rotation=(0, 90, 0), material=CLAW, name='claw_main')
kit.add_part('weapon_R', 'cone', (0.014, 0.09), offset=(0.08, 0.025, 0.015), rotation=(0, 70, 22), material=CLAW, name='claw_sub')
kit.add_part('hand_R', 'box', (0.07, 0.035, 0.028), offset=(0.015, 0, -0.03), material=CLAW, name='claw_guard')

# --- 姿势 ---
PULL_R = W(S, upperArm_R={'pitch': 18}, foreArm_R={'pitch': 125}, hand_R={'pitch': -8})
JAB_R = W(S, spine={'pitch': 8}, upperArm_R={'pitch': 88}, foreArm_R={'pitch': 6},
          upperArm_L={'pitch': 42}, foreArm_L={'pitch': 88})
WIND_L = W(S, spine={'pitch': -12}, chest={'pitch': -8},
           upperArm_L={'pitch': -28}, foreArm_L={'pitch': 112},
           upperArm_R={'pitch': 28}, foreArm_R={'pitch': 96})
THRUST_L = W(S, spine={'pitch': 14}, chest={'pitch': 10},
             upperArm_L={'pitch': 88, 'yaw': 8}, foreArm_L={'pitch': 0},
             upperArm_R={'pitch': 22}, foreArm_R={'pitch': 82},
             thigh_L={'pitch': 32}, shin_L={'pitch': -18})
CHAMBER = W(S, thigh_R={'pitch': 75}, shin_R={'pitch': -95}, pelvis={'loc': (0, 0, -0.12)})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.28)}, spine={'pitch': 12},
          thigh_R={'pitch': 48}, shin_R={'pitch': 16}, foot_R={'pitch': -20},
          thigh_L={'pitch': 62}, shin_L={'pitch': -95},
          upperArm_L={'pitch': 50}, foreArm_L={'pitch': 70})
TUCK = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 55}, shin_L={'pitch': -90},
         upperArm_R={'pitch': 42}, foreArm_R={'pitch': 90})
AIRCLAW = W(S, spine={'pitch': 20}, upperArm_R={'pitch': 100}, foreArm_R={'pitch': 0},
            thigh_R={'pitch': 60}, shin_R={'pitch': -20}, thigh_L={'pitch': 40}, shin_L={'pitch': -80})
GUARD = W(S, spine={'pitch': -8},
          upperArm_R={'pitch': 52}, foreArm_R={'pitch': 102},
          upperArm_L={'pitch': 56}, foreArm_L={'pitch': 96},
          thigh_L={'pitch': 25}, shin_L={'pitch': -35})
RIPOSTE = W(S, spine={'pitch': 16}, chest={'pitch': 12},
            upperArm_R={'pitch': 82, 'yaw': -15}, foreArm_R={'pitch': 0},
            upperArm_L={'pitch': 32}, foreArm_L={'pitch': 72},
            thigh_L={'pitch': 40}, shin_L={'pitch': -25})
LEAN = W(S, pelvis={'loc': (0, 0, -0.10)}, spine={'pitch': 18}, chest={'pitch': 10},
         thigh_L={'pitch': 40}, shin_L={'pitch': -50},
         upperArm_R={'pitch': 70}, foreArm_R={'pitch': 20})
DART = W(S, spine={'pitch': 25}, chest={'pitch': 15},
         upperArm_R={'pitch': 90}, foreArm_R={'pitch': 5},
         upperArm_L={'pitch': 70}, foreArm_L={'pitch': 15},
         thigh_L={'pitch': 50}, shin_L={'pitch': -30}, thigh_R={'pitch': -5})
PREP = W(S, pelvis={'loc': (0, 0, -0.18)},
         thigh_L={'pitch': 50}, shin_L={'pitch': -85},
         thigh_R={'pitch': 35}, shin_R={'pitch': -70},
         upperArm_L={'pitch': 20}, foreArm_L={'pitch': 80})
RISE = W(S, spine={'pitch': -8},
         upperArm_L={'pitch': 155}, foreArm_L={'pitch': 0},
         upperArm_R={'pitch': 40}, foreArm_R={'pitch': 90},
         thigh_L={'pitch': 30}, shin_L={'pitch': -55})
CHARGE = W(S, pelvis={'loc': (0, 0, -0.15)}, spine={'pitch': -15},
           upperArm_L={'pitch': -40}, foreArm_L={'pitch': 100},
           upperArm_R={'pitch': -30}, foreArm_R={'pitch': 110},
           thigh_L={'pitch': 45}, shin_L={'pitch': -80})
DIVE = W(S, spine={'pitch': 18}, chest={'pitch': 12}, head={'pitch': 8},
         upperArm_L={'pitch': 88}, foreArm_L={'pitch': 5},
         upperArm_R={'pitch': 92}, foreArm_R={'pitch': 5},
         thigh_L={'pitch': 45}, shin_L={'pitch': -20})
WIN = W(S, upperArm_L={'pitch': 155}, foreArm_L={'pitch': 0},
        upperArm_R={'pitch': 40}, foreArm_R={'pitch': 80}, head={'pitch': -10})
IDLE2 = W(S, chest={'pitch': 4}, upperArm_L={'pitch': 28}, head={'pitch': 3})

# 招式动作：前摇 = active 起帧 - 1
kit.make_action('move_5L', 32, [(1, S), (6, PULL_R), (12, JAB_R), (14, JAB_R), (32, S)], active=(12, 14))
kit.make_action('move_5H', 46, [(1, S), (8, WIND_L), (17, THRUST_L), (21, THRUST_L), (46, S)], active=(18, 21))
kit.make_action('move_2L', 36, [(1, S), (7, CHAMBER), (13, SWEEP), (16, SWEEP), (36, S)], active=(14, 16))
kit.make_action('move_j.H', 40, [(1, S), (7, TUCK), (13, AIRCLAW), (18, AIRCLAW), (40, S)], active=(14, 18))
kit.make_action('move_5SP', 48, [(1, S), (4, GUARD), (14, GUARD), (15, RIPOSTE), (18, RIPOSTE), (48, S)], active=(15, 18))
kit.make_action('move_6SP', 52, [(1, S), (8, LEAN), (18, DART), (23, DART), (52, S)], active=(18, 23))
kit.make_action('move_2SP', 48, [(1, S), (6, PREP), (12, RISE), (17, RISE), (48, S)], active=(12, 17))
kit.make_action('move_super', 74, [(1, S), (10, CHARGE), (24, DIVE), (32, DIVE), (74, S)], active=(24, 31))
kit.make_action('idle', 60, [(1, S), (30, IDLE2), (60, S)])
kit.make_action('win', 60, [(1, S), (18, WIN), (60, WIN)])
