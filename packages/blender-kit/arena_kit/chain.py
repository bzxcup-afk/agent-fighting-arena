"""生成全身关键帧。相邻环节依次到位，非链骨在整个区间内过渡。"""
import warnings

from .pose import recover_pose
from .skeleton import BONE_NAMES


def _chain(side, names):
    return tuple(n.format(side) for n in names if n.format(side) in BONE_NAMES)


_PUNCH = ('pelvis', 'spine', 'chest', 'clavicle_{}', 'upperArm_{}', 'foreArm_{}')
_KICK = ('pelvis', 'thigh_{}', 'shin_{}', 'foot_{}', 'toe_{}')
PUNCH_CHAIN_R, PUNCH_CHAIN_L = (_chain(s, _PUNCH) for s in 'RL')
KICK_CHAIN_R, KICK_CHAIN_L = (_chain(s, _KICK) for s in 'RL')


def power_chain(start, end, chain=PUNCH_CHAIN_R, arrive=12, lag=1, active=None,
                reverse=False, lead_ease='ease_in', tail_ease='snap', start_frame=1):
    """从 start 到 end 两个姿势字典生成 (帧, 姿势, 缓动) 列表。
    chain 为非空、无重复的当前骨名序列。PUNCH_CHAIN_L/R 与 KICK_CHAIN_L/R
    分别表示左右上肢链和下肢链，自动略过当前骨架没有的关节。
    整数帧 1 ≤ start_frame < arrive，arrive 为链尾到达帧。相邻环节间隔 lag 为非负整数帧，时间不足会压缩并警告。
    active 为首个有效帧或有效帧区间，默认不检查。到达晚于首个有效帧会报 ValueError。
    reverse 为真时反转链序用于收招，不检查 active。lead_ease、tail_ease 分别为前段和末段缓动。"""
    chain = tuple(chain)
    if not chain or len(set(chain)) != len(chain) or set(chain) - set(BONE_NAMES):
        raise ValueError('发力链应由不重复的现有骨骼组成')
    if not all(type(v) is int for v in (arrive, lag, start_frame)) or not 1 <= start_frame < arrive or lag < 0:
        raise ValueError('要求 1 ≤ start_frame < arrive，lag 为非负整数')
    if reverse:
        chain = chain[::-1]
    elif active is not None and arrive > (active if isinstance(active, int) else active[0]):
        raise ValueError('发力链末端不能晚于首个有效帧')
    if len(chain) > 1:
        step = min(lag, (arrive - start_frame - 1) // (len(chain) - 1))
        if step < lag:
            warnings.warn('前摇不足，lag 已压缩到 %d' % step, stacklevel=2)
        lag = step
    due = {bone: arrive - i * lag for i, bone in enumerate(reversed(chain))}
    keys = [(start_frame, recover_pose(start, start), lead_ease if lag else tail_ease)]
    for frame in sorted(set(due.values())):
        pose = recover_pose(start, end, (frame - start_frame) / (arrive - start_frame))
        for bone, target in due.items():
            # 相邻环节允许重叠，避免末段在单帧内伸直整条手臂。
            begin = start_frame + (target - min(due.values())) // 2
            progress = min(1.0, max(0.0, (frame - begin) / (target - begin)))
            if target == arrive and tail_ease == 'snap':
                progress *= progress
            source = recover_pose({bone: start.get(bone, {})}, {bone: end.get(bone, {})}, progress)
            if bone in source:
                pose[bone] = dict(source[bone])
            else:
                pose.pop(bone, None)
        keys.append((frame, pose if frame < arrive else recover_pose(end, end),
                     tail_ease if frame + lag >= arrive else lead_ease))
    return keys
