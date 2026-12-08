# 布衣外形范例：把下面的部件与自己的招式动作一起写入 build.py。
WEAVE = kit.texture('robe_weave', 512, [
    {'type': 'solid', 'color': (0.62, 0.18, 0.12)},
    {'type': 'noise', 'color': (0.5, 0.14, 0.1), 'color2': (0.7, 0.22, 0.15), 'scale': 16, 'opacity': 0.5},
    {'type': 'weave', 'count': 48, 'amount': 0.25},
    {'type': 'stitch', 'color': (0.85, 0.7, 0.35), 'at': (0.04, 0.96), 'width': 0.008, 'dashes': 40, 'axis': 'u'},
], seed=3)
WEAVE_N = kit.normal_texture('robe_weave_n', 512, [
    {'type': 'weave', 'count': 48, 'amount': 1.0},
], strength=1.5)
CLOTH = kit.material('cloth', roughness=0.85, base_color_map=WEAVE, normal_map=WEAVE_N, normal_strength=0.6)
TRIM = kit.material('trim', color=(0.85, 0.7, 0.35), roughness=0.5, metallic=0.3)
SKIN = kit.material('skin', color=(0.86, 0.68, 0.55), roughness=0.6)

# 躯干、头和腰带用平滑着色的刚性部件。
kit.add_part('chest', 'capsule', (0.15, 0.22), offset=(0, 0, 0.08), material=CLOTH, smooth=True, uv='cylinder')
kit.add_part('spine', 'capsule', (0.13, 0.12), material=CLOTH, smooth=True, uv='cylinder')
kit.add_part('pelvis', 'torus', (0.14, 0.03), offset=(0, 0, 0.02), material=TRIM, smooth=True)
kit.add_part('neck', 'cylinder', (0.045, 0.1), offset=(0, 0, 0.05), material=SKIN, smooth=True)
kit.add_part('head', 'sphere', (0.1, 0.09, 0.12), offset=(0, 0, 0.1), material=SKIN, smooth=True)

for side in ('L', 'R'):
    # 从肩到腕是连续的一条袖管，肘部渐变权重，袖口外张。
    sleeve = kit.add_sleeve(['upperArm_' + side, 'foreArm_' + side], [0.075, 0.07, 0.095],
                           material=CLOTH, blend=0.25)
    sleeve.modifiers.new('round', 'SUBSURF').levels = 1
    kit.apply_modifiers(sleeve)
    kit.add_part('hand_' + side, 'sphere', (0.045, 0.04, 0.06),
                 offset=(0, 0, -0.05), material=SKIN, smooth=True)
    # 裤管跨过膝关节，脚踝处收窄；鞋子可以继续用刚性件。
    kit.add_sleeve(['thigh_' + side, 'shin_' + side], [0.09, 0.075, 0.06], material=CLOTH)
    kit.add_part('foot_' + side, 'box', (0.2, 0.08, 0.06), offset=(0.05, 0, -0.06), material=TRIM)

# 下摆越靠近底部越跟着同侧大腿走。
kit.add_skirt(0.17, 0.3, 0.45, material=CLOTH, follow=0.85)
