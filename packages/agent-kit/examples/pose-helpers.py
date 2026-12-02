from math import acos, atan2, degrees, hypot

# 动作辅助函数（可直接粘进 build.py 用，不依赖 bpy；站立骨架：骨盆高 0.95 m、大腿 0.43 m、小腿 0.42 m）。
# 思路：先定"基础姿势"，每个关键帧都从它派生，只改这一帧要变的量；双脚落点用 legs() 反解，不靠手填膝盖角度。

def legs(p, rx, rz, lx, lz, foot_r=0, foot_l=0):
    """矢状面（侧视）两根腿的解算。(rx, rz) / (lx, lz) 是右 / 左脚踝相对骨盆原点的水平、竖直位置（米，+X 向前，
    竖直为离地高度：踩地面时约 0.10）。骨盆被压低（loc 的 z 为负）后脚仍留在你指定的点上，所以脚不会滑、不会悬空。
    够不着时会自动伸直。写入 thigh / shin / foot 的 pitch；foot_r / foot_l 是脚掌相对地面的额外俯仰。
    若 manifest 里改了 body.leg，把 a、b 乘上同一比例。"""
    hip = p["pelvis"]
    x, _, z = hip["loc"]
    tilt = hip.get("pitch", 0)
    for side, ax, az, foot in (("R", rx, rz, foot_r), ("L", lx, lz, foot_l)):
        dx, dz = ax - x, .95 + z - az
        reach = max(.04, min(.849, hypot(dx, dz)))
        a, b = .43, .42
        knee = degrees(acos((reach * reach - a * a - b * b) / (2 * a * b)))
        thigh = degrees(atan2(dx, dz) + acos((a * a + reach * reach - b * b) / (2 * a * reach)))
        p["thigh_" + side] = {"pitch": thigh + tilt}
        p["shin_" + side] = {"pitch": -knee}
        p["foot_" + side] = {"pitch": foot - thigh + knee}
    return p


def rot(v):
    """数字当 pitch；三元组是 (pitch, yaw, roll)。"""
    return {"pitch": v} if isinstance(v, (int, float)) else dict(zip(("pitch", "yaw", "roll"), v))


def pose(x=0, z=-.085, hip=0, twist=-12, lean=3, shoulders=7, head=-4,
         ar=(51, -8, -12), er=103, al=(31, 7, 13), el=104,
         feet=(.25, .10, -.27, .10), kick=None, roll=0):
    """一个完整姿势。默认是一个侧身格斗架势：
    x / z 骨盆前后、上下位移（z 越负越蹲）；hip 骨盆前后倾；twist 躯干整体扭转（分摊到脊柱、胸、颈、头，头反向补偿，
    视线才不会跟着身体转走）；lean / shoulders 脊柱和胸的前倾；ar / er 右上臂 / 前臂，al / el 左上臂 / 前臂；
    feet 是 legs() 的四个脚踝落点；feet=None 时用 kick（{骨骼名: pitch 或 (pitch, yaw, roll)}）手填腿，用于抬腿、倒地。"""
    p = {
        "pelvis": {"loc": (x, 0, z), "pitch": hip, "roll": roll},
        "spine": {"pitch": lean, "yaw": twist * .42},
        "chest": {"yaw": twist * .58, "pitch": shoulders},
        "neck": {"pitch": -3, "yaw": -twist * .33},
        "head": {"pitch": head, "yaw": -twist * .48},
        "upperArm_R": rot(ar), "foreArm_R": rot(er),
        "upperArm_L": rot(al), "foreArm_L": rot(el),
        "hand_R": {"pitch": -5}, "hand_L": {"pitch": -8},
    }
    if feet:
        legs(p, *feet)
    if kick:
        for bone, value in kick.items():
            p[bone] = rot(value)
    return p

# 用法示例：
#   STAND = pose()
#   CROUCH = pose(z=-.33, lean=13)                                   # 蹲下，脚还留在原处
#   kit.make_action("idle", 66, [(1, STAND), (24, pose(z=-.07, twist=-11)), (66, STAND)])   # 首尾同一姿势才能循环
#   kit.make_action("move_5L", 24, [(1, STAND), (6, pose(x=-.04, twist=-22, ar=(60, -8, -20), er=120)),   # 蓄力：先反向拧
#                   (12, pose(x=.05, twist=8, ar=(88, 0, 0), er=8)), (24, STAND)], active=(11, 14))      # 出拳：转腰 + 伸臂
