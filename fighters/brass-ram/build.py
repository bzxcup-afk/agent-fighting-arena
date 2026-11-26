# 黄铜冲角：厚重的黄铜蒸汽机器人，钢制羊角、胸口红色炉心。
# 打法：用冲角突进撞进对手身边，近身用勾拳和低扫压制。
S = kit.STANCE
W = kit.pose_with

BRASS = kit.material('brass', color=(0.78, 0.56, 0.20), metallic=0.9, roughness=0.35)
STEEL = kit.material('steel', color=(0.35, 0.36, 0.38), metallic=0.8, roughness=0.45)
GLOW = kit.material('core', color=(0.9, 0.2, 0.1), emissive=(1.0, 0.25, 0.1), emissive_strength=4.0)

# 外形
kit.add_part('pelvis', 'box', (0.34, 0.28, 0.18), offset=(0, 0, 0.04), material=STEEL)
kit.add_part('spine', 'cylinder', (0.13, 0.22), offset=(0, 0, 0.10), material=STEEL)
kit.add_part('chest', 'box', (0.42, 0.36, 0.30), offset=(0.02, 0, 0.10), material=BRASS)
kit.add_part('chest', 'sphere', (0.05, 0.05, 0.05), offset=(0.22, 0, 0.12), material=GLOW)
kit.add_part('neck', 'cylinder', (0.06, 0.10), offset=(0, 0, 0.05), material=STEEL)
kit.add_part('head', 'box', (0.20, 0.18, 0.16), offset=(0.02, 0, 0.08), material=BRASS)
kit.add_part('head', 'torus', (0.09, 0.03), offset=(0, 0.10, 0.12), rotation=(90, 0, 0), material=STEEL)
kit.add_part('head', 'torus', (0.09, 0.03), offset=(0, -0.10, 0.12), rotation=(90, 0, 0), material=STEEL)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'sphere', (0.11, 0.11, 0.10), material=BRASS)
    kit.add_part('upperArm_' + side, 'cylinder', (0.055, 0.28), offset=(0, 0, -0.15), material=STEEL)
    kit.add_part('foreArm_' + side, 'cylinder', (0.075, 0.26), offset=(0, 0, -0.13), material=BRASS)
    kit.add_part('hand_' + side, 'box', (0.12, 0.11, 0.11), offset=(0, 0, -0.05), material=STEEL)
    kit.add_part('thigh_' + side, 'cylinder', (0.07, 0.40), offset=(0, 0, -0.21), material=STEEL)
    kit.add_part('shin_' + side, 'cylinder', (0.085, 0.40), offset=(0, 0, -0.21), material=BRASS)
    kit.add_part('foot_' + side, 'box', (0.22, 0.12, 0.06), offset=(0.07, 0, -0.06), material=STEEL)

# 招式姿势
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
HOOK = W(S, upperArm_R={'pitch': 80}, foreArm_R={'pitch': 20})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -30}, foreArm_R={'pitch': 100})
HAMMER = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 65}, foreArm_R={'pitch': 0},
           thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
LOWKICK = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
            foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
CHARGE = W(S, spine={'pitch': 30}, chest={'pitch': 10}, head={'pitch': 20}, upperArm_R={'pitch': 10}, upperArm_L={'pitch': 10})
CROUCH_WIND = W(kit.CROUCH, spine={'pitch': 25})
RAMPAGE = W(CHARGE, upperArm_R={'pitch': 70}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 70}, foreArm_L={'pitch': 0})

# 招式动作
kit.make_action('move_5L', 29, [(1, S), (5, PULL), (11, HOOK), (13, HOOK), (29, S)], active=(11, 13))
kit.make_action('move_5H', 50, [(1, S), (9, WIND_H), (19, HAMMER), (24, HAMMER), (50, S)], active=(20, 24))
kit.make_action('move_2L', 37, [(1, S), (8, CHAMBER), (15, LOWKICK), (17, LOWKICK), (37, S)], active=(15, 17))
kit.make_action('move_j.H', 36, [(1, S), (7, KNEE), (13, KNEE), (18, KNEE), (36, S)], active=(13, 18))
kit.make_action('move_6SP', 47, [(1, S), (4, CHARGE), (21, CHARGE), (47, S)], active=(17, 21))
kit.make_action('move_super', 72, [(1, S), (10, CROUCH_WIND), (24, RAMPAGE), (30, RAMPAGE), (72, S)], active=(25, 30))
