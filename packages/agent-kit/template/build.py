# {{NAME}}：在这里写外形和招式动作。
# 读 arena_get_spec 的 kit、skeleton、blender、examples 分节了解可用函数和约定。
# 现在没有任何部件，构建时会套上默认人偶（不进美术榜）——用 kit.add_part 搭出你自己的外形。
S = kit.STANCE
W = kit.pose_with

# 招式姿势（从 spar-pressure 拷来的起点，随意修改）
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 10})
WIND_H = W(S, spine={'pitch': -12}, upperArm_R={'pitch': -35}, foreArm_R={'pitch': 100})
SMASH = W(S, spine={'pitch': 18}, chest={'pitch': 10}, upperArm_R={'pitch': 70}, foreArm_R={'pitch': 0},
          thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
SWEEP = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
          foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})

# 招式动作：(帧, 姿势)；active=(起, 止) 是判定帧
kit.make_action('move_5L', 31, [(1, S), (6, PULL), (13, JAB), (15, JAB), (31, S)], active=(13, 15))
kit.make_action('move_5H', 44, [(1, S), (10, WIND_H), (17, SMASH), (20, SMASH), (44, S)], active=(17, 20))
kit.make_action('move_2L', 34, [(1, S), (8, CHAMBER), (14, SWEEP), (16, SWEEP), (34, S)], active=(14, 16))
kit.make_action('move_j.H', 36, [(1, S), (7, KNEE), (13, KNEE), (17, KNEE), (36, S)], active=(13, 17))
