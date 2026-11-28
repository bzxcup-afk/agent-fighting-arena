# 空蝉 Utsusemi：褪壳留影的忍者。深靛忍装、红围巾、白面具，背后一对半透明蝉翼。
# 打法：站在对手攻击距离外一步诱其挥空，再用 5SP 影袭贴身反击；跳入则 2SP 蝉蜕升对空。
S = kit.STANCE
W = kit.pose_with
M = kit.material

# ---------- 材质 ----------
CLOTH = M('cloth', color=(0.09, 0.11, 0.19), roughness=0.85)
WRAP = M('wrap', color=(0.20, 0.22, 0.30), roughness=0.80)
SCARF = M('scarf', color=(0.72, 0.07, 0.09), roughness=0.60)
MASK = M('mask', color=(0.90, 0.88, 0.84), roughness=0.70)
DARK = M('dark', color=(0.02, 0.02, 0.03), roughness=0.35)
WING = M('wing', color=(0.72, 0.88, 0.82), alpha=0.55, roughness=0.25, metallic=0.10)

# ---------- 外形 ----------
# 躯干
kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.06), (0.16, -0.03), (0.15, 0.10), (0.0, 0.13)], segments=8, material=CLOTH)
kit.add_part('spine', 'box', (0.24, 0.20, 0.20), offset=(0, 0, 0.10), material=CLOTH)
kit.add_part('chest', 'extrude', None, profile=[(-0.13, 0.0), (0.13, 0.0), (0.17, 0.20), (-0.17, 0.20)], depth=0.28, material=CLOTH)
kit.add_part('spine', 'torus', (0.13, 0.03), offset=(0, 0, 0.04), material=SCARF)
kit.add_part('pelvis', 'torus', (0.135, 0.025), offset=(0, 0, 0.055), material=SCARF)
# 头部
kit.add_part('neck', 'cylinder', (0.05, 0.10), offset=(0, 0, 0.05), material=WRAP)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=MASK)
kit.add_part('head', 'cone', (0.16, 0.13), offset=(0, 0, 0.19), material=CLOTH)
kit.add_part('head', 'box', (0.02, 0.025, 0.012), offset=(0.095, 0.045, 0.125), material=DARK)
kit.add_part('head', 'box', (0.02, 0.025, 0.012), offset=(0.095, -0.045, 0.125), material=DARK)
# 围巾领结与后飘巾尾
kit.add_part('chest', 'sphere', (0.07, 0.06, 0.06), offset=(0.13, -0.02, 0.17), material=SCARF)
kit.add_part('chest', 'box', (0.035, 0.05, 0.30), offset=(-0.09, 0.09, 0.06), rotation=(18, 0, 0), material=SCARF)
kit.add_part('chest', 'box', (0.03, 0.04, 0.24), offset=(-0.13, -0.06, 0.02), rotation=(26, 0, -10), material=SCARF)
# 蝉翼：半透明，本体识别点
kit.add_part('chest', 'extrude', None, profile=[(0.0, 0.0), (-0.34, 0.26), (-0.10, 0.06)], depth=0.015,
             offset=(-0.10, 0.13, 0.12), material=WING)
kit.add_part('chest', 'extrude', None, profile=[(0.0, 0.0), (-0.34, 0.26), (-0.10, 0.06)], depth=0.015,
             offset=(-0.10, -0.13, 0.12), material=WING)
# 四肢
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.045, 0.20), offset=(0, 0, -0.14), material=CLOTH)
    kit.add_part('upperArm_' + side, 'sphere', (0.075, 0.075, 0.06), offset=(0, 0, -0.03), material=WRAP)
    kit.add_part('foreArm_' + side, 'cylinder', (0.04, 0.22), offset=(0, 0, -0.12), material=WRAP)
    kit.add_part('hand_' + side, 'box', (0.065, 0.05, 0.08), offset=(0, 0, -0.05), material=WRAP)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.30), offset=(0, 0, -0.21), material=CLOTH)
    kit.add_part('shin_' + side, 'cylinder', (0.045, 0.36), offset=(0, 0, -0.19), material=CLOTH)
    kit.add_part('foot_' + side, 'box', (0.16, 0.07, 0.045), offset=(0.07, 0, -0.06), material=DARK)

# ---------- 招式姿势 ----------
# 5L 影手：前手短刺，出手快、收得也快
L_CH = W(S, spine={'yaw': -8}, chest={'yaw': -6}, upperArm_R={'pitch': 25, 'yaw': -12}, foreArm_R={'pitch': 100})
L_HIT = W(S, spine={'yaw': 6}, chest={'yaw': 8}, upperArm_R={'pitch': 92, 'yaw': -6}, foreArm_R={'pitch': 0},
          thigh_L={'pitch': 10}, shin_L={'pitch': -6})
# 5H 贯手：全身送出的长贯手，距离远但收招长（自己挥空会被罚，所以只用来确反）
H_CH = W(S, spine={'pitch': -12, 'yaw': -14}, chest={'yaw': -8}, upperArm_R={'pitch': -35, 'yaw': -18},
         foreArm_R={'pitch': 130}, upperArm_L={'pitch': 10}, foreArm_L={'pitch': 100},
         thigh_R={'pitch': 18}, shin_R={'pitch': -25})
H_HIT = W(S, spine={'pitch': 14, 'yaw': 14}, chest={'yaw': 10}, upperArm_R={'pitch': 105, 'yaw': -4},
          foreArm_R={'pitch': 0}, upperArm_L={'pitch': -25}, foreArm_L={'pitch': 30},
          thigh_L={'pitch': 30}, shin_L={'pitch': -18})
# 2L 绊腿：贴地快踢，牵制与起攻用
K_CH = W(S, pelvis={'loc': (0, 0, -0.18)}, spine={'pitch': -5}, thigh_R={'pitch': 45}, shin_R={'pitch': -80})
K_SW = W(S, pelvis={'loc': (0, 0, -0.28)}, spine={'pitch': 12}, thigh_R={'pitch': 45}, shin_R={'pitch': -10},
         foot_R={'pitch': -12}, thigh_L={'pitch': 62}, shin_L={'pitch': -100})
# j.H 膝坠：滞空压制的膝撞
J_TK = W(S, thigh_R={'pitch': 85}, shin_R={'pitch': -110}, thigh_L={'pitch': 55}, shin_L={'pitch': -100},
         upperArm_R={'pitch': 30}, foreArm_R={'pitch': 90}, upperArm_L={'pitch': 20}, foreArm_L={'pitch': 80})
J_KD = W(S, spine={'pitch': 8}, thigh_R={'pitch': 58}, shin_R={'pitch': 12}, foot_R={'pitch': -12},
         thigh_L={'pitch': 30}, shin_L={'pitch': -85}, upperArm_R={'pitch': 60}, foreArm_R={'pitch': 10},
         upperArm_L={'pitch': -30}, foreArm_L={'pitch': 40})
# 5SP 影袭：低姿蓄力后一步贴身，突进距离在 moves.json 里
R_CH = W(S, pelvis={'loc': (0, 0, -0.18)}, spine={'pitch': -12}, chest={'pitch': -6},
         upperArm_R={'pitch': -25}, foreArm_R={'pitch': 120}, upperArm_L={'pitch': -20}, foreArm_L={'pitch': 110},
         thigh_L={'pitch': 40}, shin_L={'pitch': -70}, thigh_R={'pitch': 30}, shin_R={'pitch': -60})
R_LG = W(S, spine={'pitch': 18}, chest={'pitch': 8}, upperArm_R={'pitch': 100}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': -35}, foreArm_L={'pitch': 25}, thigh_L={'pitch': 45}, shin_L={'pitch': -25},
         thigh_R={'pitch': 10}, shin_R={'pitch': -15})
# 2SP 蝉蜕升：对空无敌升拳
A_PR = W(S, pelvis={'loc': (0, 0, -0.12)}, spine={'pitch': -8}, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 100},
         thigh_L={'pitch': 40}, shin_L={'pitch': -70}, thigh_R={'pitch': 30}, shin_R={'pitch': -60})
A_RI = W(S, spine={'pitch': -6}, upperArm_R={'pitch': 165}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': 20}, foreArm_L={'pitch': 40}, thigh_L={'pitch': 25}, shin_L={'pitch': -55},
         thigh_R={'pitch': 35}, shin_R={'pitch': -75})
# super 空蝉乱舞：褪壳蓄势，双手贯手乱舞收尾
U_WD = W(S, pelvis={'loc': (0, 0, -0.22)}, spine={'pitch': -16, 'yaw': -16}, chest={'yaw': -10},
         upperArm_R={'pitch': -40, 'yaw': -20}, foreArm_R={'pitch': 135}, upperArm_L={'pitch': -30}, foreArm_L={'pitch': 120},
         thigh_L={'pitch': 45}, shin_L={'pitch': -75}, thigh_R={'pitch': 35}, shin_R={'pitch': -70})
U_HT = W(S, spine={'pitch': 16, 'yaw': 12}, chest={'pitch': 8, 'yaw': 8}, upperArm_R={'pitch': 110}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': 60}, foreArm_L={'pitch': 20}, thigh_L={'pitch': 40}, shin_L={'pitch': -25}, thigh_R={'pitch': 8})
U_FN = W(S, spine={'pitch': 20, 'yaw': -6}, chest={'pitch': 12}, upperArm_R={'pitch': 150}, foreArm_R={'pitch': 0},
         upperArm_L={'pitch': 140}, foreArm_L={'pitch': 0}, thigh_L={'pitch': 50}, shin_L={'pitch': -30})

# ---------- 招式动作（前摇 = active 起始帧 - 1） ----------
kit.make_action('move_5L', 27, [(1, S), (6, L_CH), (11, L_HIT), (13, L_HIT), (27, S)], active=(11, 13))
kit.make_action('move_5H', 44, [(1, S), (9, H_CH), (16, H_HIT), (19, H_HIT), (44, S)], active=(16, 19))
kit.make_action('move_2L', 28, [(1, S), (6, K_CH), (11, K_SW), (13, K_SW), (28, S)], active=(11, 13))
kit.make_action('move_j.H', 32, [(1, S), (8, J_TK), (13, J_KD), (17, J_KD), (32, S)], active=(13, 17))
kit.make_action('move_5SP', 50, [(1, S), (8, R_CH), (17, R_LG), (18, R_LG), (22, R_LG), (50, S)], active=(18, 22))
kit.make_action('move_2SP', 41, [(1, S), (6, A_PR), (10, A_RI), (15, A_RI), (41, S)], active=(10, 15))
kit.make_action('move_super', 66, [(1, S), (10, U_WD), (14, U_WD), (21, U_HT), (27, U_HT), (34, U_FN), (66, S)], active=(21, 27))
