# 纸鹤拳师：白纸折叠的轻盈身形，红色腰带、斗笠、背后一对纸翼。
# 打法：远程纸鹤牵制，对手跳进来就用升鹤对空。
S = kit.STANCE
W = kit.pose_with

PAPER = kit.material('paper', color=(0.93, 0.91, 0.86), roughness=0.9)
CREASE = kit.material('crease', color=(0.75, 0.72, 0.66), roughness=0.9)
RED = kit.material('sash', color=(0.75, 0.08, 0.10), roughness=0.6)
INK = kit.material('ink', color=(0.05, 0.05, 0.06), roughness=0.4)

# 外形
kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.05), (0.17, -0.02), (0.15, 0.12), (0.0, 0.14)], segments=6, material=PAPER)
kit.add_part('spine', 'box', (0.22, 0.20, 0.22), offset=(0, 0, 0.10), material=PAPER)
kit.add_part('spine', 'torus', (0.13, 0.025), offset=(0, 0, 0.04), material=RED)
kit.add_part('chest', 'extrude', None, profile=[(-0.12, 0.0), (0.12, 0.0), (0.16, 0.22), (-0.16, 0.22)], depth=0.26, material=PAPER)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=CREASE)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=PAPER)
kit.add_part('head', 'cone', (0.16, 0.12), offset=(0, 0, 0.20), material=CREASE)
kit.add_part('head', 'box', (0.02, 0.10, 0.012), offset=(0.095, 0, 0.11), material=INK)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.045, 0.22), offset=(0, 0, -0.15), material=PAPER)
    kit.add_part('foreArm_' + side, 'cone', (0.09, 0.24), offset=(0, 0, -0.13), rotation=(180, 0, 0), material=PAPER)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=CREASE)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.30), offset=(0, 0, -0.21), material=PAPER)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=PAPER)
    kit.add_part('foot_' + side, 'box', (0.17, 0.07, 0.04), offset=(0.07, 0, -0.06), material=INK)
WING = [(0.0, 0.0), (-0.35, 0.25), (-0.10, 0.05)]
kit.add_part('chest', 'extrude', None, profile=WING, depth=0.02, offset=(-0.12, 0.12, 0.15), material=PAPER)
kit.add_part('chest', 'extrude', None, profile=WING, depth=0.02, offset=(-0.12, -0.12, 0.15), material=PAPER)

# 招式姿势
PULL_R = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -30}, foreArm_R={'pitch': 100})
PALM = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 65}, foreArm_R={'pitch': 0},
         thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
LOWKICK = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
            foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
SWEEP_WIND = W(S, pelvis={'loc': (0, 0, -0.45)}, spine={'pitch': 18}, thigh_R={'pitch': 70}, shin_R={'pitch': -90},
               thigh_L={'pitch': 90}, shin_L={'pitch': -125})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.60)}, spine={'pitch': 25}, thigh_R={'pitch': 70}, shin_R={'pitch': 0},
          foot_R={'pitch': -10}, thigh_L={'pitch': 100}, shin_L={'pitch': -140})
TUCKISH = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 60}, shin_L={'pitch': -100})
AIRKICK = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': 10}, thigh_L={'pitch': 40}, shin_L={'pitch': -100})
WIND_T = W(S, upperArm_R={'pitch': -50}, foreArm_R={'pitch': 90})
RELEASE = W(S, chest={'pitch': 10}, upperArm_R={'pitch': 60}, foreArm_R={'pitch': 0})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
STORM = W(S, head={'pitch': -20}, upperArm_R={'pitch': 170}, foreArm_R={'pitch': 0},
          upperArm_L={'pitch': 170}, foreArm_L={'pitch': 0})

# 招式动作：(帧, 姿势)；前摇 = active 开始帧 - 1
kit.make_action('move_5L', 30, [(1, S), (6, PULL_R), (12, JAB), (14, JAB), (30, S)], active=(12, 14))
kit.make_action('move_5H', 46, [(1, S), (9, WIND_H), (18, PALM), (22, PALM), (46, S)], active=(19, 22))
kit.make_action('move_2L', 37, [(1, S), (8, CHAMBER), (15, LOWKICK), (17, LOWKICK), (37, S)], active=(15, 17))
kit.make_action('move_j.H', 44, [(1, S), (8, TUCKISH), (16, AIRKICK), (21, AIRKICK), (44, S)], active=(16, 21))
kit.make_action('move_5SP', 49, [(1, S), (10, WIND_T), (20, RELEASE), (23, RELEASE), (49, S)], active=(21, 23), spawn=21)
kit.make_action('move_6SP', 46, [(1, S), (9, SWEEP_WIND), (18, SWEEP), (20, SWEEP), (46, S)], active=(18, 20))
kit.make_action('move_2SP', 48, [(1, S), (6, PREP), (13, RISE), (18, RISE), (48, S)], active=(13, 18))
kit.make_action('move_super', 58, [(1, S), (7, PREP), (15, STORM), (22, STORM), (58, S)], active=(15, 22))
