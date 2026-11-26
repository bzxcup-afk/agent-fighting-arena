# 铁犀：深灰铸铁重甲，额前一只弯角，肩上宽大护甲，腰间橙色警示条。
# 打法（压制型陪练）：角冲撞贴身，近身用指令投"犀抱"和低扫二择，开局先蓄力（攻击增益）。
S = kit.STANCE
W = kit.pose_with

IRON = kit.material('iron', color=(0.30, 0.32, 0.35), metallic=0.85, roughness=0.5)
DARK = kit.material('dark', color=(0.14, 0.14, 0.16), metallic=0.6, roughness=0.6)
HORN = kit.material('horn', color=(0.85, 0.80, 0.68), roughness=0.4)
WARN = kit.material('warn', color=(0.95, 0.45, 0.05), emissive=(1.0, 0.45, 0.05), emissive_strength=2.0)

# 外形
kit.add_part('pelvis', 'box', (0.38, 0.30, 0.20), offset=(0, 0, 0.04), material=DARK)
kit.add_part('pelvis', 'box', (0.40, 0.32, 0.04), offset=(0, 0, 0.13), material=WARN)
kit.add_part('spine', 'cylinder', (0.15, 0.22), offset=(0, 0, 0.10), material=DARK)
kit.add_part('chest', 'box', (0.46, 0.40, 0.32), offset=(0.02, 0, 0.10), material=IRON)
kit.add_part('neck', 'cylinder', (0.08, 0.10), offset=(0, 0, 0.05), material=DARK)
kit.add_part('head', 'box', (0.24, 0.20, 0.18), offset=(0.03, 0, 0.08), material=IRON)
kit.add_part('head', 'cone', (0.06, 0.20), offset=(0.15, 0, 0.16), rotation=(0, 60, 0), material=HORN)
for side, y in (('L', 1), ('R', -1)):
    kit.add_part('chest', 'box', (0.24, 0.16, 0.10), offset=(0, 0.26 * y, 0.22), material=IRON)
    kit.add_part('upperArm_' + side, 'cylinder', (0.07, 0.28), offset=(0, 0, -0.15), material=DARK)
    kit.add_part('foreArm_' + side, 'cylinder', (0.085, 0.26), offset=(0, 0, -0.13), material=IRON)
    kit.add_part('hand_' + side, 'box', (0.13, 0.12, 0.12), offset=(0, 0, -0.05), material=DARK)
    kit.add_part('thigh_' + side, 'cylinder', (0.08, 0.40), offset=(0, 0, -0.21), material=DARK)
    kit.add_part('shin_' + side, 'cylinder', (0.09, 0.40), offset=(0, 0, -0.21), material=IRON)
    kit.add_part('foot_' + side, 'box', (0.24, 0.13, 0.07), offset=(0.07, 0, -0.06), material=DARK)

# 姿势
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 10})
WIND_H = W(S, spine={'pitch': -12}, upperArm_R={'pitch': -35}, foreArm_R={'pitch': 100})
SMASH = W(S, spine={'pitch': 18}, chest={'pitch': 10}, upperArm_R={'pitch': 70}, foreArm_R={'pitch': 0},
          thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
GORE = W(S, spine={'pitch': 35}, chest={'pitch': 10}, head={'pitch': 25}, upperArm_R={'pitch': -20}, upperArm_L={'pitch': -20})
REACH = W(S, spine={'pitch': 20}, upperArm_R={'pitch': 75}, foreArm_R={'pitch': 20}, upperArm_L={'pitch': 75}, foreArm_L={'pitch': 20})
HUG = W(S, spine={'pitch': -10}, upperArm_R={'pitch': 100}, foreArm_R={'pitch': 70}, upperArm_L={'pitch': 100}, foreArm_L={'pitch': 70})
FLEX = W(S, spine={'pitch': -8}, upperArm_R={'pitch': 90, 'roll': 60}, foreArm_R={'pitch': 110},
         upperArm_L={'pitch': 90, 'roll': -60}, foreArm_L={'pitch': 110})
LOW_CHARGE = W(kit.CROUCH, spine={'pitch': 30}, head={'pitch': 20})
STAMPEDE = W(GORE, spine={'pitch': 45}, thigh_L={'pitch': 40}, shin_L={'pitch': -30})

# 招式动作：(帧, 姿势)；前摇 = active 开始帧 − 1
kit.make_action('move_5L', 31, [(1, S), (6, PULL), (13, JAB), (15, JAB), (31, S)], active=(13, 15))
kit.make_action('move_5H', 44, [(1, S), (10, WIND_H), (17, SMASH), (20, SMASH), (44, S)], active=(17, 20))
kit.make_action('move_2L', 34, [(1, S), (8, CHAMBER), (14, SWEEP), (16, SWEEP), (34, S)], active=(14, 16))
kit.make_action('move_j.H', 36, [(1, S), (7, KNEE), (13, KNEE), (17, KNEE), (36, S)], active=(13, 17))
kit.make_action('move_6SP', 41, [(1, S), (4, GORE), (18, GORE), (41, S)], active=(15, 18))
kit.make_action('move_2SP', 53, [(1, S), (12, REACH), (19, REACH), (21, HUG), (40, HUG), (53, S)], active=(19, 21))
kit.make_action('move_5SP', 23, [(1, S), (9, FLEX), (16, FLEX), (23, S)], active=(9, 9))
kit.make_action('move_super', 67, [(1, S), (12, LOW_CHARGE), (23, STAMPEDE), (27, STAMPEDE), (67, S)], active=(23, 27))
