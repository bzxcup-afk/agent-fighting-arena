# 白狐：白发狐面的轻身剑客，朱红腰带、蓬松狐尾、宽袖白袍。
# 打法：中距离晃步 + 狐火逼对手行动，抓挥空用突进贴身反击。
S = kit.STANCE
W = kit.pose_with

FUR = kit.material('fur', color=(0.94, 0.93, 0.90), roughness=0.85)
CREAM = kit.material('cream', color=(0.80, 0.78, 0.72), roughness=0.9)
VERM = kit.material('vermilion', color=(0.82, 0.22, 0.07), roughness=0.55)
INK = kit.material('ink', color=(0.06, 0.06, 0.07), roughness=0.4)
GOLD = kit.material('gold', color=(0.86, 0.69, 0.29), metallic=0.8, roughness=0.3)
FOXFIRE = kit.material('foxfire', color=(1.0, 0.58, 0.22), roughness=0.35,
                       emissive=(1.0, 0.42, 0.10), emissive_strength=3.0)

# ---------- 外形 ----------
# 白袍裙摆
kit.add_part('pelvis', 'lathe', None,
             profile=[(0.0, -0.08), (0.23, -0.05), (0.19, 0.08), (0.14, 0.22), (0.10, 0.30), (0.0, 0.32)],
             segments=12, material=FUR)
# 腰与胸
kit.add_part('spine', 'cylinder', (0.115, 0.22), offset=(0, 0, 0.10), material=FUR)
kit.add_part('spine', 'torus', (0.132, 0.030), offset=(0, 0, 0.02), material=VERM)
kit.add_part('chest', 'lathe', None,
             profile=[(0.0, 0.0), (0.15, 0.02), (0.16, 0.14), (0.10, 0.24), (0.0, 0.26)],
             segments=12, material=FUR)
kit.add_part('chest', 'torus', (0.075, 0.022), offset=(0, 0, 0.235), material=VERM)
kit.add_part('chest', 'box', (0.02, 0.05, 0.05), offset=(0.155, 0, 0.14), material=GOLD)
kit.add_part('chest', 'sphere', (0.075, 0.075, 0.06), offset=(0, 0.175, 0.18), material=VERM)
kit.add_part('chest', 'sphere', (0.075, 0.075, 0.06), offset=(0, -0.175, 0.18), material=VERM)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=CREAM)
# 狐狸头：吻部、狐面、眼缝、双耳
kit.add_part('head', 'sphere', (0.115, 0.105, 0.125), offset=(0, 0, 0.10), material=FUR)
kit.add_part('head', 'cone', (0.062, 0.15), offset=(0.10, 0, 0.055), rotation=(0, 90, 0), material=CREAM)
kit.add_part('head', 'sphere', (0.022, 0.022, 0.022), offset=(0.165, 0, 0.055), material=INK)
kit.add_part('head', 'box', (0.045, 0.17, 0.085), offset=(0.075, 0, 0.115), material=CREAM)
kit.add_part('head', 'box', (0.03, 0.05, 0.024), offset=(0.105, 0.055, 0.145), material=INK)
kit.add_part('head', 'box', (0.03, 0.05, 0.024), offset=(0.105, -0.055, 0.145), material=INK)
kit.add_part('head', 'cone', (0.075, 0.19), offset=(-0.02, 0.085, 0.245), material=FUR)
kit.add_part('head', 'cone', (0.075, 0.19), offset=(-0.02, -0.085, 0.245), material=FUR)
kit.add_part('head', 'cone', (0.042, 0.10), offset=(0.0, 0.085, 0.265), material=VERM)
kit.add_part('head', 'cone', (0.042, 0.10), offset=(0.0, -0.085, 0.265), material=VERM)
# 狐尾：自腰后向上卷，尾尖染朱红
TAIL = [(-0.13, -0.02, 0.105), (-0.21, 0.08, 0.125), (-0.28, 0.20, 0.135),
        (-0.32, 0.32, 0.125), (-0.34, 0.43, 0.105), (-0.34, 0.52, 0.075)]
for i, (tx, tz, r) in enumerate(TAIL):
    kit.add_part('pelvis', 'sphere', (r, r, r), offset=(tx, 0, tz),
                 material=VERM if i >= 4 else FUR)
# 四肢
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.050, 0.22), offset=(0, 0, -0.15), material=FUR)
    kit.add_part('foreArm_' + side, 'cone', (0.11, 0.28), offset=(0, 0, -0.14), rotation=(180, 0, 0), material=FUR)
    kit.add_part('foreArm_' + side, 'torus', (0.078, 0.016), offset=(0, 0, -0.265), material=VERM)
    kit.add_part('hand_' + side, 'box', (0.08, 0.06, 0.095), offset=(0, 0, -0.05), material=CREAM)
    kit.add_part('thigh_' + side, 'capsule', (0.065, 0.30), offset=(0, 0, -0.21), material=FUR)
    kit.add_part('shin_' + side, 'cylinder', (0.055, 0.40), offset=(0, 0, -0.21), material=FUR)
    kit.add_part('foot_' + side, 'box', (0.18, 0.075, 0.045), offset=(0.07, 0, -0.06), material=INK)
# 狐火弹体（导出为 projectile_5SP 节点）
kit.add_part('hand_R', 'sphere', (0.10, 0.10, 0.10), offset=(0, 0, -0.10), material=FOXFIRE,
             name='projectile_5SP')

# ---------- 招式姿势 ----------
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, chest={'pitch': 5}, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -14}, chest={'yaw': -22}, upperArm_R={'pitch': -40}, foreArm_R={'pitch': 100})
PALM = W(S, spine={'pitch': 24}, chest={'pitch': 10, 'yaw': 16}, upperArm_R={'pitch': 88},
         foreArm_R={'pitch': 0}, thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.26)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
TUCKISH = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 60}, shin_L={'pitch': -100})
AIRKICK = W(S, thigh_R={'pitch': 75}, shin_R={'pitch': 15}, foot_R={'pitch': -10},
            thigh_L={'pitch': 40}, shin_L={'pitch': -100})
WIND_FIRE = W(S, spine={'pitch': -10}, chest={'yaw': -18}, upperArm_R={'pitch': 30}, foreArm_R={'pitch': 115},
              thigh_L={'pitch': 28}, shin_L={'pitch': -35})
FLICK = W(S, spine={'pitch': 12}, chest={'pitch': 6, 'yaw': 14}, upperArm_R={'pitch': 80}, foreArm_R={'pitch': 4},
          upperArm_L={'pitch': 26}, foreArm_L={'pitch': 92}, thigh_L={'pitch': 32}, shin_L={'pitch': -28})
LOAD = W(S, pelvis={'loc': (0, 0, -0.18)}, spine={'pitch': 12},
         thigh_L={'pitch': 50}, shin_L={'pitch': -80}, thigh_R={'pitch': 45}, shin_R={'pitch': -75},
         upperArm_R={'pitch': 20}, foreArm_R={'pitch': 110})
DASH_PALM = W(S, spine={'pitch': 22}, chest={'pitch': 8},
              upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0},
              upperArm_L={'pitch': -25}, foreArm_L={'pitch': 110},
              thigh_L={'pitch': 40}, shin_L={'pitch': -50}, thigh_R={'pitch': -25}, shin_R={'pitch': -20})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -6}, upperArm_R={'pitch': 165}, foreArm_R={'pitch': 5},
         upperArm_L={'pitch': 30}, foreArm_L={'pitch': 80}, thigh_L={'pitch': 25}, shin_L={'pitch': -55})
REACH = W(S, spine={'pitch': 10}, chest={'pitch': 8},
          upperArm_R={'pitch': 80}, foreArm_R={'pitch': 5},
          upperArm_L={'pitch': 76}, foreArm_L={'pitch': 5})
GRAB = W(S, pelvis={'loc': (0, 0, -0.06)}, spine={'pitch': -12}, chest={'pitch': -10},
         upperArm_R={'pitch': 60}, foreArm_R={'pitch': 60},
         upperArm_L={'pitch': 56}, foreArm_L={'pitch': 64})

# ---------- 招式动作 ----------
# 5L 狐爪：10 前摇 / 3 生效 / 15 收招
kit.make_action('move_5L', 28, [(1, S), (7, PULL), (11, JAB), (13, JAB), (28, S)], active=(11, 13))
# 5H 长掌：15 前摇 / 4 生效 / 23 收招
kit.make_action('move_5H', 42, [(1, S), (9, WIND_H), (16, PALM), (19, PALM), (42, S)], active=(16, 19))
# 2L 低扫：12 前摇 / 3 生效 / 18 收招
kit.make_action('move_2L', 33, [(1, S), (8, CHAMBER), (13, SWEEP), (15, SWEEP), (33, S)], active=(13, 15))
# j.H 落踢：13 前摇 / 5 生效 / 20 收招
kit.make_action('move_j.H', 38, [(1, S), (8, TUCKISH), (14, AIRKICK), (18, AIRKICK), (38, S)], active=(14, 18))
# 5SP 狐火：17 前摇 / 3 生效 / 26 收招，第 18 帧放出弹体
kit.make_action('move_5SP', 46, [(1, S), (9, WIND_FIRE), (14, WIND_FIRE), (18, FLICK), (20, FLICK), (46, S)],
                active=(18, 20), spawn=18)
# 6SP 贴身突袭：15 前摇 / 4 生效 / 25 收招，位移 6–13 帧（1200 u）
kit.make_action('move_6SP', 44, [(1, S), (7, LOAD), (16, DASH_PALM), (19, DASH_PALM), (44, S)], active=(16, 19))
# 2SP 升狐：12 前摇 / 6 生效 / 28 收招
kit.make_action('move_2SP', 46, [(1, S), (7, PREP), (13, RISE), (18, RISE), (46, S)], active=(13, 18))
# super 狐嫁（指令投）：18 前摇 / 4 生效 / 36 收招
kit.make_action('move_super', 58, [(1, S), (6, REACH), (14, REACH), (19, GRAB), (22, GRAB), (58, S)], active=(19, 22))
