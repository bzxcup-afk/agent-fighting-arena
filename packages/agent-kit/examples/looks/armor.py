# 硬壳外形范例：把下面的部件与自己的招式动作一起写入 build.py。
PLATE = kit.material('plate', color=(0.24, 0.36, 0.46), metallic=0.65, roughness=0.36)
JOINT = kit.material('joint', color=(0.12, 0.13, 0.17), roughness=0.75)

# 胸甲的边缘先倒角，再细分一层；保留窄的腹甲与腰甲。
plate = kit.add_part('chest', 'box', (0.32, 0.24, 0.30),
                     offset=(0, 0, 0.08), material=PLATE, smooth=True, name='breastplate')
plate.modifiers.new('edge', 'BEVEL').width = 0.015
plate.modifiers.new('round', 'SUBSURF').levels = 1
kit.apply_modifiers(plate)
kit.add_part('spine', 'box', (0.24, 0.20, 0.18), offset=(0, 0, 0.10), material=PLATE)
kit.add_part('pelvis', 'box', (0.26, 0.22, 0.16), offset=(0, 0, 0.04), material=PLATE)
kit.add_part('neck', 'cylinder', (0.05, 0.10), offset=(0, 0, 0.05), material=JOINT, smooth=True)
kit.add_part('head', 'sphere', (0.11, 0.095, 0.12),
             offset=(0, 0, 0.10), material=PLATE, smooth=True)

# 圆肩甲只设计左侧，用 mirror=True 生成另一侧；单块甲片仍各自随骨骼走。
kit.add_part('upperArm_L', 'sphere', (0.085, 0.09, 0.07),
             offset=(0, 0.025, 0), material=PLATE, smooth=True, mirror=True)

# 护臂、护腿与相邻甲片在关节处分段，给肘和膝留出转动空间。
kit.add_part('upperArm_L', 'cylinder', (0.059, 0.17),
             offset=(0, 0, -0.14), material=JOINT, smooth=True, mirror=True)
kit.add_part('foreArm_L', 'cylinder', (0.07, 0.18),
             offset=(0, 0, -0.12), material=PLATE, smooth=True, mirror=True)
kit.add_part('hand_L', 'box', (0.085, 0.075, 0.095),
             offset=(0, 0, -0.05), material=JOINT, mirror=True)
kit.add_part('thigh_L', 'cylinder', (0.083, 0.27),
             offset=(0, 0, -0.20), material=JOINT, smooth=True, mirror=True)
kit.add_part('shin_L', 'cylinder', (0.074, 0.29),
             offset=(0, 0, -0.19), material=PLATE, smooth=True, mirror=True)
kit.add_part('foot_L', 'box', (0.19, 0.09, 0.06),
             offset=(0.05, 0, -0.06), material=PLATE, mirror=True)
