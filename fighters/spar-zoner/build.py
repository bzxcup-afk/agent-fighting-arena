# 灯笼术士：深蓝长袍、宽檐纸帽，右手提一盏暖黄灯笼，袍摆垂到膝下。
# 打法（控距型陪练）：灯火弹远程牵制，对手跳进就升灯对空，被逼近就向后瞬移拉开。
S = kit.STANCE
W = kit.pose_with

ROBE = kit.material('robe', color=(0.10, 0.16, 0.35), roughness=0.8)
TRIM = kit.material('trim', color=(0.80, 0.70, 0.35), metallic=0.6, roughness=0.4)
SKIN = kit.material('skin', color=(0.85, 0.72, 0.60), roughness=0.7)
LAMP = kit.material('lamp', color=(1.0, 0.75, 0.30), emissive=(1.0, 0.65, 0.2), emissive_strength=5.0)

# 外形
kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.40), (0.24, -0.40), (0.19, 0.12), (0.0, 0.14)], segments=8, material=ROBE)
kit.add_part('spine', 'cylinder', (0.13, 0.24), offset=(0, 0, 0.10), material=ROBE)
kit.add_part('chest', 'box', (0.30, 0.30, 0.28), offset=(0, 0, 0.10), material=ROBE)
kit.add_part('chest', 'box', (0.04, 0.32, 0.26), offset=(0.15, 0, 0.10), material=TRIM)
kit.add_part('neck', 'cylinder', (0.05, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=SKIN)
kit.add_part('head', 'cone', (0.24, 0.10), offset=(0, 0, 0.21), material=TRIM)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'cone', (0.08, 0.28), offset=(0, 0, -0.15), rotation=(180, 0, 0), material=ROBE)
    kit.add_part('foreArm_' + side, 'cone', (0.10, 0.26), offset=(0, 0, -0.13), rotation=(180, 0, 0), material=ROBE)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=SKIN)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.30), offset=(0, 0, -0.21), material=ROBE)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=ROBE)
    kit.add_part('foot_' + side, 'box', (0.17, 0.08, 0.05), offset=(0.07, 0, -0.06), material=TRIM)
kit.add_part('hand_R', 'sphere', (0.08, 0.08, 0.10), offset=(0, 0, -0.16), material=LAMP)

# 姿势
PULL = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -40}, foreArm_R={'pitch': 90})
SWING = W(S, spine={'pitch': 15}, upperArm_R={'pitch': 80}, foreArm_R={'pitch': -10}, thigh_L={'pitch': 30}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
TUCK = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 60}, shin_L={'pitch': -100})
AIRKICK = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': 10}, thigh_L={'pitch': 40}, shin_L={'pitch': -100})
LAMP_BACK = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -60}, foreArm_R={'pitch': 80})
LAMP_THROW = W(S, chest={'pitch': 12}, upperArm_R={'pitch': 75}, foreArm_R={'pitch': 0})
FADE = W(kit.CROUCH, spine={'pitch': 25}, upperArm_R={'pitch': 30}, upperArm_L={'pitch': 30})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GATHER = W(S, spine={'pitch': -15}, upperArm_R={'pitch': -70}, foreArm_R={'pitch': 100}, upperArm_L={'pitch': -40}, foreArm_L={'pitch': 90})
BLOOM = W(S, chest={'pitch': 15}, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 85}, foreArm_L={'pitch': 0})

# 招式动作
kit.make_action('move_5L', 29, [(1, S), (5, PULL), (11, JAB), (13, JAB), (29, S)], active=(11, 13))
kit.make_action('move_5H', 44, [(1, S), (10, WIND_H), (17, SWING), (20, SWING), (44, S)], active=(17, 20))
kit.make_action('move_2L', 33, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (33, S)], active=(13, 15))
kit.make_action('move_j.H', 37, [(1, S), (7, TUCK), (14, AIRKICK), (18, AIRKICK), (37, S)], active=(14, 18))
kit.make_action('move_5SP', 46, [(1, S), (11, LAMP_BACK), (19, LAMP_THROW), (20, LAMP_THROW), (46, S)], active=(19, 20), spawn=19)
kit.make_action('move_6SP', 21, [(1, S), (6, FADE), (7, FADE), (14, FADE), (21, S)], active=(7, 7))
kit.make_action('move_2SP', 52, [(1, S), (7, PREP), (15, RISE), (20, RISE), (52, S)], active=(15, 20))
kit.make_action('move_super', 60, [(1, S), (14, GATHER), (24, BLOOM), (25, BLOOM), (60, S)], active=(24, 25), spawn=24)
