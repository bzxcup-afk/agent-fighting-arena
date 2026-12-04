# 炭火拳僧 ember-monk：赤铜僧袍、黑腰带与绑腿、斜挂念珠；正架左脚在前，右手后手重拳、右腿后腿回旋踢，掷火球牵制。
# 范例写法：① 带参数的站姿函数 base()，所有关键帧从它派生；② kit.pose_from 局部改动、kit.prev 沿用上一键；
# ③ 关键帧第三项写缓动；④ 蓄力时躯干反拧、头补偿；⑤ 生效帧前后密键；⑥ kit.legs 定脚踝、lock= 让支撑脚锁地；⑦ 自制 idle / 走路；⑧ 回旋踢（move_5H）：提膝 → 转髋拧前脚、上身后仰 → 小腿最后甩开，转髋段不锁地。


def base(x=0.0, z=-.08, twist=0, lean=4, rx=-.26, lx=.24, rz=.10, lz=.10, **bones):
    """站姿：骨盆前后 x、下沉 z；twist 是躯干拧转（正 = 右肩向前），脊柱 : 胸 = 0.4 : 0.6，颈和头反向补偿。"""
    p = {'pelvis': {'loc': (x, 0, z)},
         'spine': {'pitch': lean, 'yaw': -10 + twist * .4}, 'chest': {'pitch': lean / 2, 'yaw': -6 + twist * .6},
         'neck': {'yaw': 6 - twist * .4}, 'head': {'pitch': -4, 'yaw': 10 - twist * .6},
         'upperArm_R': {'pitch': 42, 'yaw': -12}, 'foreArm_R': {'pitch': 105},
         'upperArm_L': {'pitch': 38, 'yaw': 10}, 'foreArm_L': {'pitch': 100}}
    return kit.pose_from(kit.legs(p, r=(rx, rz), l=(lx, lz)), **bones)


def both(up, fore, yaw=0, hand=0):
    """双手对称：只写右臂，kit.mirror_pose 生成左臂（_R→_L，yaw 取反）。用法 base(..., **both(140, 10, hand=-50))。"""
    r = {'upperArm_R': {'pitch': up, 'yaw': yaw}, 'foreArm_R': {'pitch': fore}, 'hand_R': {'pitch': hand}}
    return {**r, **kit.mirror_pose(r)}


def sweep(yaw, pitch=66):
    """扫腿直接写骨骼（kit.legs 膝盖总往前弯）：大腿斜到脚擦地、小腿伸直，yaw 绕髋画弧（右腿 -120 身后外侧，0 正前）。"""
    return {'thigh_R': {'pitch': pitch, 'yaw': yaw}, 'shin_R': 0, 'foot_R': -40}


ROBE = kit.material('robe', color=(0.55, 0.20, 0.08), roughness=0.8)
PANT = kit.material('pant', color=(0.30, 0.12, 0.06), roughness=0.9)
SASH = kit.material('sash', color=(0.80, 0.52, 0.12), roughness=0.6)
SKIN = kit.material('skin', color=(0.78, 0.56, 0.42), roughness=0.6)
DARK = kit.material('belt', color=(0.06, 0.05, 0.05), roughness=0.7)
BEAD = kit.material('bead', color=(0.35, 0.22, 0.12), roughness=0.4)
WRAP = kit.material('wrap', color=(0.85, 0.80, 0.70), roughness=0.9)
EMBER = kit.material('ember', color=(1.0, 0.45, 0.1), emissive=(1.0, 0.35, 0.05), emissive_strength=4.0)

kit.add_part('pelvis', 'lathe', None, profile=[(0, -.10), (.19, -.10), (.20, .06), (.15, .16), (0, .17)], segments=12, material=ROBE)
kit.add_part('spine', 'lathe', None, profile=[(0, 0), (.15, 0), (.16, .20), (0, .21)], segments=12, material=ROBE)
kit.add_part('spine', 'torus', (.155, .03), offset=(0, 0, .03), material=DARK)
kit.add_part('spine', 'box', (.02, .05, .20), offset=(.16, .06, -.06), rotation=(8, 0, 0), material=DARK)  # 腰带结垂下
kit.add_part('chest', 'extrude', None, profile=[(-.13, 0), (.13, 0), (.19, .24), (-.19, .24)], depth=.24, rotation=(0, 0, 90), material=ROBE)
kit.add_part('chest', 'box', (.02, .08, .36), offset=(.125, 0, .12), rotation=(40, 0, 0), material=SASH)  # 袈裟斜搭
kit.add_part('chest', 'torus', (.12, .018), offset=(.03, 0, .20), rotation=(0, 25, 0), material=BEAD)  # 念珠
kit.add_part('neck', 'cylinder', (.05, .10), offset=(0, 0, .05), material=SKIN)
kit.add_part('head', 'sphere', (.10, .09, .115), offset=(0, 0, .10), material=SKIN)
kit.add_part('head', 'box', (.02, .11, .012), offset=(.095, 0, .12), material=DARK)  # 浓眉
for y in (-.03, 0, .03):
    kit.add_part('head', 'sphere', (.012, .012, .012), offset=(.03, y, .215), material=EMBER)  # 头顶戒疤
for s in ('L', 'R'):
    kit.add_part('upperArm_' + s, 'capsule', (.055, .24) if s == 'R' else (.07, .22), offset=(0, 0, -.14), material=SKIN if s == 'R' else ROBE)  # 右肩袒露
    kit.add_part('foreArm_' + s, 'lathe', None, profile=[(0, .02), (.05, .02), (.09, -.25), (0, -.25)], segments=10, material=ROBE)  # 袖口外张
    kit.add_part('hand_' + s, 'box', (.08, .07, .09), offset=(0, 0, -.05), material=WRAP)
    kit.add_part('thigh_' + s, 'lathe', None, profile=[(0, .03), (.11, .03), (.13, -.20), (.09, -.42), (0, -.42)], segments=10, material=PANT)  # 宽裤
    kit.add_part('shin_' + s, 'capsule', (.055, .40), offset=(0, 0, -.22), material=DARK)  # 绑腿
    kit.add_part('foot_' + s, 'box', (.19, .09, .07), offset=(.06, 0, -.05), material=WRAP)
kit.add_part('hand_R', 'sphere', (.09, .09, .09), offset=(.10, 0, -.05), material=EMBER, name='projectile_5SP')  # 火球外观

S = base()

# 自制待机与走路：待机首尾同一姿势才能循环；走路是格斗步（前脚先迈、后脚跟上），脚抬起时离地
kit.make_action('idle', 60, [(1, S, 'ease_in'), (15, base(z=-.095, lean=6, twist=-3), 'ease_out'),
                             (30, base(z=-.105, lean=7, twist=-5), 'ease_in'), (45, base(z=-.09, lean=5, twist=-2), 'ease_out'), (60, S)])
kit.make_action('walk_f', 30, [(1, S), (8, base(z=-.07, lx=.34, lz=.17), 'ease_out'), (15, base(z=-.09, lx=.30, rx=-.32)),
                               (23, base(z=-.07, lx=.26, rx=-.20, rz=.15), 'ease_out'), (30, S)])
kit.make_action('walk_b', 30, [(1, S), (8, base(z=-.07, rx=-.36, rz=.17), 'ease_out'), (15, base(z=-.09, rx=-.32, lx=.18)),
                               (23, base(z=-.07, lx=.20, lz=.15, rx=-.28), 'ease_out'), (30, S)])

# 招式：前摇 = active 开始帧 - 1（与 moves.json 的帧数规则对应）；蓄力 ease_in，出手 snap / linear，收招 ease_out
WIND = base(z=-.10, twist=-12, upperArm_R={'pitch': 30}, foreArm_R=120)
kit.make_action('move_5L', 30, [
    (1, S), (5, WIND, 'ease_in'), (9, kit.pose_from(WIND, upperArm_R=40), 'snap'),
    (11, base(x=.04, z=-.10, twist=18, lean=7, upperArm_R=76, foreArm_R=35), 'linear'),
    (12, base(x=.06, z=-.10, twist=28, lean=9, upperArm_R={'pitch': 86, 'yaw': 8}, foreArm_R=2, upperArm_L=20, foreArm_L=115), 'linear'),
    (14, kit.prev(chest={'yaw': 14}), 'ease_out'),  # 拳到了，胸口晚两帧跟上
    (19, base(x=.03, twist=10, upperArm_R=62, foreArm_R=70), 'ease_out'), (24, base(twist=3, upperArm_R=48, foreArm_R=95)), (30, S)],
    active=(12, 14), lock={'L': (1, 30), 'R': (1, 30)})  # 双脚整招不动，骨盆前送时也不滑
def kick(pitch, yaw, shin, roll=-70, foot=-30):
    """右腿回旋踢直接写骨骼：大腿 pitch 抬起、yaw 向外开、roll 把膝盖翻成朝侧面，小腿 shin 负值 = 屈膝（0 = 伸直）。"""
    return {'thigh_R': {'pitch': pitch, 'yaw': yaw, 'roll': roll}, 'shin_R': shin, 'foot_R': foot}


GUARD = dict(upperArm_L={'pitch': 70, 'yaw': 20}, foreArm_L=120, upperArm_R={'pitch': -30, 'yaw': -30}, foreArm_R=40)  # 前手护脸，后手向后甩配重
kit.make_action('move_5H', 46, [  # 后腿回旋踢：重心移到前脚 → 提膝 → 转髋、前脚拧、上身后仰 → 小腿最后甩开 → 收回提膝 → 落地
    (1, S), (5, base(x=.06, z=-.12, twist=-16, lean=2, lx=.22), 'ease_in'),  # 重心压到前脚，上身反拧蓄力
    (10, base(x=.08, z=-.06, twist=-12, lean=-4, pelvis={'yaw': 15}, upperArm_R=20, foreArm_R=110, **kick(70, -20, -125, -30)), 'ease_in'),  # 提膝收腿
    (14, base(x=.08, z=-.05, twist=-6, lean=-12, pelvis={'yaw': 45}, foot_L={'yaw': 35}, **GUARD, **kick(82, -45, -115)), 'snap'),  # 转髋，前脚脚尖外转
    (17, base(x=.06, z=-.05, twist=0, lean=-18, pelvis={'yaw': 65}, foot_L={'yaw': 50}, **GUARD, **kick(88, -50, -60)), 'linear'),
    (19, base(x=.05, z=-.06, twist=4, lean=-22, pelvis={'yaw': 75}, foot_L={'yaw': 55}, **GUARD, **kick(90, -45, -5, foot=-45)), 'linear'),  # 小腿最后甩开
    (22, kit.prev(pelvis={'yaw': 85}, thigh_R={'yaw': -35}), 'ease_out'),  # 踢穿过去
    (27, base(x=.06, z=-.06, twist=-4, lean=-10, pelvis={'yaw': 55}, foot_L={'yaw': 40}, upperArm_R=20, foreArm_R=110, **kick(72, -40, -120)), 'ease_out'),  # 收回提膝
    (34, base(x=.04, z=-.12, twist=-8, lean=0, pelvis={'yaw': 20}, foot_L={'yaw': 15}, rx=-.30, rz=.14), 'ease_out'),  # 落回后方
    (40, base(z=-.10, twist=-3, rx=-.28)), (46, S)],
    active=(19, 22), lock={'L': (1, 5), 'R': (1, 4)})  # 5 帧以后骨盆开始转、前脚要拧，不能再锁地
kit.make_action('move_2L', 37, [
    (1, S), (5, base(z=-.22, lean=12, twist=-6), 'ease_in'), (10, base(x=-.04, z=-.28, lean=18, twist=-12, rx=-.08, rz=.24), 'ease_in'),
    (13, base(z=-.28, lean=22, twist=2, rx=.30, rz=.20), 'snap'),  # 先提膝再弹出
    (15, base(x=.04, z=-.27, lean=28, twist=12, rx=.66, rz=.16, upperArm_L=55, foreArm_L=70), 'linear'),
    (17, kit.prev(chest={'yaw': 8}), 'ease_out'), (23, base(z=-.28, lean=18, rx=.25, rz=.22), 'ease_out'),
    (30, base(z=-.18, lean=10, rx=-.20, rz=.14)), (37, S)], active=(15, 17))
AIR = dict(rx=-.05, rz=.35, lx=.10, lz=.40)
kit.make_action('move_j.H', 44, [
    (1, base(**AIR)), (8, base(twist=-14, lean=-4, rx=-.12, rz=.50, lx=.10, lz=.52), 'ease_in'),
    (13, base(twist=-4, lean=4, rx=.22, rz=.55, lx=0, lz=.55), 'snap'),
    (16, base(twist=16, lean=-10, rx=.62, rz=.40, lx=-.05, lz=.55), 'linear'), (21, kit.prev(head={'pitch': 4}), 'ease_out'),
    (28, base(twist=6, rx=.25, rz=.45, lx=.05, lz=.48), 'ease_out'), (36, base(**AIR)), (44, S)], active=(16, 21))
kit.make_action('move_5SP', 49, [
    (1, S), (6, base(z=-.11, twist=-18, upperArm_R={'pitch': -20, 'yaw': -20}, foreArm_R=110), 'ease_in'),
    (12, base(z=-.13, twist=-28, lean=-2, upperArm_R={'pitch': -35, 'yaw': -25}, foreArm_R=100, upperArm_L=60, foreArm_L=60), 'ease_in'),
    (17, kit.prev(chest={'yaw': -22}), 'snap'),  # 蓄满停半拍
    (19, base(x=.06, z=-.13, twist=10, lean=8, upperArm_R=55, foreArm_R=50), 'linear'),
    (21, base(x=.10, z=-.14, twist=30, lean=12, upperArm_R={'pitch': 88, 'yaw': 5}, foreArm_R=5, upperArm_L=10, foreArm_L=120), 'linear'),
    (23, kit.prev(chest={'yaw': 20}), 'ease_out'), (33, base(x=.06, z=-.12, twist=14, upperArm_R=70, foreArm_R=40), 'ease_out'),
    (41, base(x=.02, twist=5, upperArm_R=50, foreArm_R=90)), (49, S)], active=(21, 23), spawn=21, lock={'L': (1, 49), 'R': (1, 49)})
LOW = dict(x=.12, z=-.50, lean=30, head=-28, upperArm_L={'pitch': 58, 'yaw': 15}, foreArm_L=5, hand_L=-70)  # 左手撑地
kit.make_action('move_6SP', 46, [  # 前脚 lx 不动当轴，骨盆压低、拧过去，右腿伸直贴地从身后扫到前面
    (1, S), (6, base(x=.04, z=-.30, lean=14, twist=-10, rz=.24), 'ease_in'),  # 后脚先离地
    (8, base(x=.07, z=-.38, lean=20, twist=-20, pelvis={'yaw': -4}, upperArm_L=40, foreArm_L=40, **sweep(-110, 72)), 'ease_in'),  # 先把腿向身后外侧甩开，再落到地面
    (11, base(x=.10, z=-.46, lean=26, twist=-24, pelvis={'yaw': -8}, upperArm_L=40, foreArm_L=30, **sweep(-170, 63)), 'ease_in'),
    (15, base(**LOW, twist=-16, pelvis={'yaw': -10}, upperArm_R=20, foreArm_R=90, **sweep(-125)), 'linear'),
    (17, base(**LOW, twist=4, pelvis={'yaw': 0}, upperArm_R=0, foreArm_R=70, **sweep(-60)), 'linear'),
    (18, base(**LOW, twist=16, pelvis={'yaw': 5}, upperArm_R={'pitch': -10, 'yaw': -30}, foreArm_R=60, **sweep(-30)), 'linear'),
    (20, base(**LOW, twist=30, pelvis={'yaw': 10}, upperArm_R={'pitch': -20, 'yaw': -35}, foreArm_R=50, **sweep(0)), 'ease_out'),
    (24, kit.prev(**sweep(15, 66), chest={'yaw': 14}), 'ease_out'),  # 扫过头再收住
    (27, base(**dict(LOW, z=-.42), twist=20, pelvis={'yaw': 8}, upperArm_R={'pitch': -10, 'yaw': -30}, foreArm_R=60, thigh_R={'pitch': 84, 'yaw': 10}, shin_R=-70, foot_R=-10), 'ease_out'),  # 起身一点、屈膝，脚贴地收回；直腿直接拉回会穿地
    (31, base(x=.08, z=-.44, lean=24, twist=10, upperArm_L=45, foreArm_L=40, rx=.42, rz=.12), 'ease_out'),  # 收腿：脚贴地拉回身前
    (39, base(x=.03, z=-.24, lean=12, rx=-.20, rz=.16)), (46, S)], active=(18, 20))  # 骨盆 yaw 全程在动，所以不开 lock
kit.make_action('move_2SP', 48, [
    (1, S), (5, base(z=-.22, lean=14, twist=-14, upperArm_R=5, foreArm_R=120), 'ease_in'),
    (9, base(z=-.26, lean=16, twist=-20, upperArm_R=-10, foreArm_R=125), 'snap'),
    (12, base(z=-.05, lean=-2, twist=10, upperArm_R=110, foreArm_R=60), 'linear'),
    (13, base(z=.02, lean=-8, twist=24, rx=-.20, rz=.16, upperArm_R=160, foreArm_R=15, head={'pitch': -18}), 'linear'),
    (18, kit.prev(chest={'pitch': -10}), 'ease_out'), (28, base(z=-.06, lean=-2, twist=10, upperArm_R=120, foreArm_R=50), 'ease_out'),
    (38, base(z=-.10, twist=4, upperArm_R=60, foreArm_R=90)), (48, S)], active=(13, 18))
RISE = dict(x=-.12, z=-.02, lean=14, head=-12, rx=.26, rz=.52, lz=.13)  # 提右膝、前脚踮起；骨盆后撤：手伸得越前 L_eff 越大，前摇下限跟着变长
kit.make_action('move_super', 58, [  # 蹲身蓄力 → 后腿蹬地 → 双掌向前上方约 50° 托出 → 定住 → 收
    (1, S), (4, base(z=-.18, lean=10, twist=-10, **both(20, 130)), 'ease_in'),
    (9, base(x=-.04, z=-.32, lean=20, head=-14, rx=-.34, **both(-20, 135, yaw=-25)), 'constant'),
    (13, kit.prev(spine={'pitch': 26}), 'snap'),  # 定格蓄力四帧后爆发
    (14, base(x=-.08, z=-.10, lean=14, rx=-.20, rz=.18, **both(105, 50, 8, -30)), 'linear'),
    (15, base(**RISE, **both(160, 10, 8, -55)), 'linear'),
    (17, base(**dict(RISE, x=-.11, z=0), **both(163, 6, 8, -60)), 'ease_out'),
    (22, kit.prev(chest={'pitch': 2}), 'ease_out'),
    (34, base(x=-.02, z=-.04, lean=2, rx=.10, rz=.22, **both(110, 50)), 'ease_out'),
    (46, base(z=-.08, **both(65, 92))), (58, S)], active=(15, 22))
