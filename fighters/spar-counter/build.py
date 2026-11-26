# 竹影：清瘦的竹编斗篷剑客，墨绿竹甲，背负一束竹简，头戴竹笠。
# 打法（防反型陪练）：等对手出手，用"竹影当身"接住后反击；对手不出手就瞬移到身后。
S = kit.STANCE
W = kit.pose_with

BAMBOO = kit.material('bamboo', color=(0.42, 0.55, 0.25), roughness=0.7)
DEEP = kit.material('deep', color=(0.14, 0.24, 0.12), roughness=0.8)
STRAW = kit.material('straw', color=(0.78, 0.68, 0.42), roughness=0.9)
SKIN = kit.material('skin', color=(0.80, 0.68, 0.56), roughness=0.7)

# 外形
kit.add_part('pelvis', 'box', (0.26, 0.24, 0.18), offset=(0, 0, 0.04), material=DEEP)
kit.add_part('spine', 'cylinder', (0.11, 0.22), offset=(0, 0, 0.10), material=DEEP)
kit.add_part('chest', 'box', (0.28, 0.30, 0.28), offset=(0, 0, 0.10), material=BAMBOO)
kit.add_part('chest', 'lathe', None, profile=[(0.0, 0.10), (0.30, -0.25), (0.26, -0.30), (0.0, 0.02)], segments=8, material=STRAW)
kit.add_part('chest', 'cylinder', (0.05, 0.55), offset=(-0.16, 0.08, 0.12), rotation=(0, 20, 0), material=BAMBOO)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=SKIN)
kit.add_part('head', 'sphere', (0.09, 0.09, 0.11), offset=(0, 0, 0.10), material=SKIN)
kit.add_part('head', 'cone', (0.22, 0.09), offset=(0, 0, 0.20), material=STRAW)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.045, 0.24), offset=(0, 0, -0.15), material=BAMBOO)
    kit.add_part('foreArm_' + side, 'cylinder', (0.05, 0.26), offset=(0, 0, -0.13), material=DEEP)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=SKIN)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.32), offset=(0, 0, -0.21), material=DEEP)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=BAMBOO)
    kit.add_part('foot_' + side, 'box', (0.17, 0.07, 0.04), offset=(0.07, 0, -0.06), material=STRAW)

# 姿势
PULL = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -35}, foreArm_R={'pitch': 100})
CUT = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 70}, foreArm_R={'pitch': -5},
        thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GUARD = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 60}, foreArm_R={'pitch': 100}, upperArm_L={'pitch': 50}, foreArm_L={'pitch': 110})
RIPOSTE = W(S, spine={'pitch': 20}, chest={'pitch': 10}, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0},
            thigh_L={'pitch': 40}, shin_L={'pitch': -25})
VANISH = W(kit.CROUCH, spine={'pitch': 35}, upperArm_R={'pitch': -30}, upperArm_L={'pitch': -30})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
REACH = W(S, spine={'pitch': 25}, upperArm_R={'pitch': 80}, foreArm_R={'pitch': 10}, upperArm_L={'pitch': 80}, foreArm_L={'pitch': 10})
BIND = W(S, spine={'pitch': -15}, upperArm_R={'pitch': 120}, foreArm_R={'pitch': 60}, upperArm_L={'pitch': 120}, foreArm_L={'pitch': 60})

# 招式动作
kit.make_action('move_5L', 30, [(1, S), (5, PULL), (12, JAB), (14, JAB), (30, S)], active=(12, 14))
kit.make_action('move_5H', 42, [(1, S), (9, WIND_H), (16, CUT), (19, CUT), (42, S)], active=(16, 19))
kit.make_action('move_2L', 33, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (33, S)], active=(13, 15))
kit.make_action('move_j.H', 34, [(1, S), (6, KNEE), (12, KNEE), (16, KNEE), (34, S)], active=(12, 16))
kit.make_action('move_5SP', 45, [(1, S), (3, GUARD), (15, GUARD), (16, RIPOSTE), (19, RIPOSTE), (45, S)], active=(16, 19))
kit.make_action('move_6SP', 25, [(1, S), (8, VANISH), (11, VANISH), (18, VANISH), (25, S)], active=(11, 11))
kit.make_action('move_2SP', 52, [(1, S), (7, PREP), (15, RISE), (20, RISE), (52, S)], active=(15, 20))
kit.make_action('move_super', 57, [(1, S), (12, REACH), (21, REACH), (23, BIND), (45, BIND), (57, S)], active=(21, 23))
