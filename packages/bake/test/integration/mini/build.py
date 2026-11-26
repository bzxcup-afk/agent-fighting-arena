# 最小角色：不做外形（自动套默认人偶），四个普通技共用一个出拳动作
PUNCH = {'upperArm_R': {'pitch': 90}}
for slot in ('5L', '5H', '2L', 'j.H'):
    kit.make_action('move_' + slot, 53, [(1, {}), (21, PUNCH), (23, PUNCH), (53, {})], active=(21, 23))
