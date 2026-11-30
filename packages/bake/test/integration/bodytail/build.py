# 体型测试角色：标准动作出拳，5H 用尾巴横扫
PUNCH = {'upperArm_R': {'pitch': 90}}
SWEEP = {'tail_1': {'yaw': 60}, 'tail_2': {'yaw': 30}}
for slot in ('5L', '2L', 'j.H'):
    kit.make_action('move_' + slot, 53, [(1, {}), (21, PUNCH), (23, PUNCH), (53, {})], active=(21, 23))
kit.make_action('move_5H', 53, [(1, {}), (20, SWEEP), (21, SWEEP), (23, SWEEP), (53, {})], active=(21, 23))
