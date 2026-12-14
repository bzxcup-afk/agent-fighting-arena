"""把 PMX 模型重绑定到 arena 骨架（纯 Python，不依赖 bpy）。

1. 映射：MMD 标准人形骨 → arena 标准骨（PRIMARY），捩骨、手指、肩、IK 等辅助骨折叠到对应标准骨（FOLD）。
2. 缩放：按「首」的高度与目标 neck 对齐，统一缩放。
3. 变换：四肢骨按方向参照骨把源骨段转到目标骨段（旋转 + 沿骨轴伸缩，伸缩比夹在 length_clamp 内）；
   手臂上臂、前臂共用一个伸缩比，手掌不伸缩（_fit_arm）；
   躯干、脖子和头整体刚性平移（都用「首」到 neck 的平移），保持模型自身的躯干和脖子比例。
   每个顶点按原权重混合各骨的变换（线性混合蒙皮，从源静止姿态到目标静止姿态）。
4. 装饰链：没映射、带权重的骨链按权重排序，每条抽成 ≤ segments 节，总数 ≤ max_decor；超预算的链刚性跟随锚点骨。
"""
import math
import re
from collections import deque
from dataclasses import dataclass, field

from .pmx import bone_tail
from .skeleton_data import SKELETON

MMD_UNIT = 0.08
_SIDES = (('左', 'L'), ('右', 'R'))
_PARENT = {b['name']: b['parent'] for b in SKELETON['bones']}

# (标准骨, 本体骨, 方向参照骨)；方向参照为 None 的只平移
PRIMARY = (
    ('pelvis', '下半身', None), ('spine', '上半身', None), ('chest', '上半身2', None),
    ('neck', '首', None), ('head', '頭', None),
) + tuple(row for jp, s in _SIDES for row in (
    ('upperArm_' + s, jp + '腕', jp + 'ひじ'),
    ('foreArm_' + s, jp + 'ひじ', jp + '手首'),
    ('hand_' + s, jp + '手首', jp + '中指１'),
    ('thigh_' + s, jp + '足', jp + 'ひざ'),
    ('shin_' + s, jp + 'ひざ', jp + '足首'),
    ('foot_' + s, jp + '足首', jp + 'つま先'),
))
# 折叠：正则 → 标准骨（{s} 换成第 1 组的左右）
FOLD = (
    (re.compile(r'^(全ての親|操作中心|センター|グルーブ|腰|腰キャンセル[左右]|[左右]尻)$'), 'pelvis'),
    (re.compile(r'^([左右])(肩P|肩|肩C|胸)$'), 'chest'),
    (re.compile(r'^([左右])腕捩\d*$'), 'upperArm_{s}'),
    (re.compile(r'^([左右])手捩\d*$'), 'foreArm_{s}'),
    (re.compile(r'^([左右])(ダミー|手先|(親|人|中|薬|小)指[0-9０-９]+)$'), 'hand_{s}'),
    (re.compile(r'^([左右])足D$'), 'thigh_{s}'),
    (re.compile(r'^([左右])ひざD$'), 'shin_{s}'),
    (re.compile(r'^([左右])(足首D|足先EX|つま先|つま先ＩＫ|足ＩＫ|足IK親)$'), 'foot_{s}'),
    (re.compile(r'^(両目|[左右]目|舌\d*|歯.*)$'), 'head'),
)
_SIDE_OF = dict(_SIDES)
LOWER_ANCHORS = frozenset(('pelvis',) + tuple(b + s for b in ('thigh_', 'shin_', 'foot_') for _, s in _SIDES))


def to_blender(p):
    """MMD（左手系，Y 上，面朝 -Z，角色左手 +X）→ 骨架坐标（右手系，Z 上，面朝 +X，左 +Y），米。"""
    return (round(-p[2] * MMD_UNIT, 9), round(p[0] * MMD_UNIT, 9), round(p[1] * MMD_UNIT, 9))


def _sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def _add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def _mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def _dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def _cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def _len(a): return math.sqrt(_dot(a, a))


def _unit(a):
    n = _len(a)
    return _mul(a, 1.0 / n) if n > 1e-12 else (0.0, 0.0, 0.0)


def _rot_between(a, b):
    """把单位向量 a 转到 b 的 3×3 旋转矩阵（行优先），Rodrigues 公式；反向时绕任一垂直轴转 180°。"""
    v, c = _cross(a, b), _dot(a, b)
    if c < -1 + 1e-9:
        axis = _unit(_cross(a, (1.0, 0.0, 0.0) if abs(a[0]) < 0.9 else (0.0, 1.0, 0.0)))
        x, y, z = axis
        return ((2 * x * x - 1, 2 * x * y, 2 * x * z), (2 * x * y, 2 * y * y - 1, 2 * y * z), (2 * x * z, 2 * y * z, 2 * z * z - 1))
    k = 1.0 / (1.0 + c)
    x, y, z = v
    return ((c + x * x * k, x * y * k - z, x * z * k + y),
            (x * y * k + z, c + y * y * k, y * z * k - x),
            (x * z * k - y, y * z * k + x, c + z * z * k))


def _apply(m, v): return (_dot(m[0], v), _dot(m[1], v), _dot(m[2], v))


_IDENTITY = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


@dataclass
class _Xf:
    hs: tuple
    ht: tuple
    rot: tuple = _IDENTITY
    axis: tuple = None
    k: float = 1.0

    def point(self, v):
        u = _sub(v, self.hs)
        if self.axis is not None:
            u = _add(u, _mul(self.axis, _dot(u, self.axis) * (self.k - 1.0)))
        return _add(self.ht, _apply(self.rot, u))

    def normal(self, n):
        if self.axis is not None:
            n = _add(n, _mul(self.axis, _dot(n, self.axis) * (1.0 / self.k - 1.0)))
        return _apply(self.rot, n)


@dataclass
class DecorChain:
    name: str
    parent: str
    points: list
    sources: list = field(default_factory=list)


@dataclass
class FitResult:
    positions: list
    normals: list
    weights: list
    decor: list
    report: dict


ARM_JOINTS = ('腕', 'ひじ', '手首', '中指１')
ARM_ELBOW_TOLERANCE = 0.04  # 网格肘与骨架肘最多错开 4 cm，再大弯肘会变形，退回逐段伸缩


def _fit_arm(xf, target, s, src, lo, hi):
    """上臂和前臂用同一伸缩比（肩到腕总长对齐骨架，攻击距离不变），手掌保持原大小。

    逐段对齐时动漫模型前臂短，会被拉长、手被缩小（Claude 样本前臂 +17%、手 −13%），手臂比例失真。
    网格肘因此不落在骨架肘上，错开超过 ARM_ELBOW_TOLERANCE 时保留逐段对齐。"""
    names = [n + s for n in ('upperArm_', 'foreArm_', 'hand_')]
    if any(p is None for p in src) or any(n not in target or n not in xf for n in names):
        return
    shoulder, elbow, wrist, finger = src
    (sh_t, el_t), (_, wr_t) = target[names[0]], target[names[1]]
    upper, fore = _sub(elbow, shoulder), _sub(wrist, elbow)
    du, df = _sub(el_t, sh_t), _sub(wr_t, el_t)
    total = _len(upper) + _len(fore)
    if min(_len(upper), _len(fore), _len(du), _len(df)) < 1e-6:
        return
    k = min(hi, max(lo, (_len(du) + _len(df)) / total))
    elbow_t = _add(sh_t, _mul(_unit(du), k * _len(upper)))
    if _len(_sub(elbow_t, el_t)) > ARM_ELBOW_TOLERANCE:
        return
    wrist_t = _add(elbow_t, _mul(_unit(df), k * _len(fore)))
    xf[names[0]] = _Xf(shoulder, sh_t, _rot_between(_unit(upper), _unit(du)), _unit(upper), k)
    xf[names[1]] = _Xf(elbow, elbow_t, _rot_between(_unit(fore), _unit(df)), _unit(fore), k)
    hand, (hd_h, hd_t) = _sub(finger, wrist), target[names[2]]
    if _len(hand) > 1e-6 and _len(_sub(hd_t, hd_h)) > 1e-6:
        xf[names[2]] = _Xf(wrist, wrist_t, _rot_between(_unit(hand), _unit(_sub(hd_t, hd_h))))


def _owner_of(name, target):
    for rx, tpl in FOLD:
        m = rx.match(name)
        if m:
            std = tpl.format(s=_SIDE_OF.get(m.group(1), '')) if '{s}' in tpl else tpl
            return std if std in target else None
    return None


def _ascii(name):
    return re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')


def fit(model, target, segments=3, max_decor=64, length_clamp=(0.75, 1.35)):
    if not isinstance(segments, int) or segments < 1 or not isinstance(max_decor, int) or max_decor < 0:
        raise ValueError('PMX 装饰链节数须为正整数，装饰骨预算须为非负整数')
    lo, hi = length_clamp
    if not (0 < lo <= hi < math.inf):
        raise ValueError('PMX 骨长伸缩范围无效')
    bones = model.bones
    index = {}
    for i, b in enumerate(bones):
        index.setdefault(b.name, i)
    if '首' not in index:
        raise ValueError('PMX 缺少「首」骨，无法确定缩放')
    neck_height = to_blender(bones[index['首']].pos)[2]
    if not 0 < neck_height < math.inf:
        raise ValueError('PMX「首」骨的高度必须为正数')
    scale = target['neck'][0][2] / neck_height

    def point(p):
        return _mul(to_blender(p), scale)

    # 1. 映射与每根标准骨的变换
    # 躯干、脖子和头共用「首」的平移，网格保持原有比例。动漫模型躯干短、腿长，
    # 若各骨各自平移到标准位置，头会被抬高、腰被压低，脖子和腰身随之拉长（Claude 样本脖子拉长约一倍）。
    neck_shift = _sub(target['neck'][0], point(bones[index['首']].pos)) if 'neck' in target else (0.0, 0.0, 0.0)
    owner = [None] * len(bones)
    xf, clamped = {}, []
    for std, src, aim in PRIMARY:
        if src not in index or std not in target:
            continue
        i = index[src]
        owner[i] = std
        hs, (ht, tt) = point(bones[i].pos), target[std]
        if aim is None:
            xf[std] = _Xf(hs, _add(hs, neck_shift))
            continue
        a = point(bones[index[aim]].pos) if aim in index else point(bone_tail(model, i))
        ds, dt = _sub(a, hs), _sub(tt, ht)
        source_length, target_length = _len(ds), _len(dt)
        if min(source_length, target_length) < 1e-6:
            xf[std] = _Xf(hs, ht)
            continue
        k = target_length / source_length
        if not lo <= k <= hi:
            clamped.append(std)
            k = min(hi, max(lo, k))
        xf[std] = _Xf(hs, ht, _rot_between(_unit(ds), _unit(dt)), _unit(ds), k)
    for jp, s in _SIDES:
        _fit_arm(xf, target, s, [point(bones[index[jp + n]].pos) if jp + n in index else None for n in ARM_JOINTS], lo, hi)
    for i, b in enumerate(bones):
        if owner[i] is None:
            owner[i] = _owner_of(b.name, target)

    def xf_of(std):
        s = std
        while s is not None and s not in xf:
            s = _PARENT.get(s)
        if s is None:
            raise ValueError('PMX 映射不到 %s 及其上级骨骼' % std)
        return xf[s]

    def anchor(i):
        j = bones[i].parent
        while j >= 0 and owner[j] is None:
            j = bones[j].parent
        return owner[j] if j >= 0 else 'pelvis'

    kids = [[] for _ in bones]
    for i, b in enumerate(bones):
        if 0 <= b.parent < len(bones):
            kids[b.parent].append(i)

    def owned_below(i):
        stack = list(kids[i])
        while stack:
            j = stack.pop()
            if owner[j] is not None:
                return True
            stack.extend(kids[j])
        return False

    # 主干上没映射到的骨（下面还挂着映射骨，如缺了「上半身2」时的替代骨）不当装饰链，折叠到锚点
    for i in range(len(bones)):
        if owner[i] is None and owned_below(i):
            owner[i] = anchor(i)

    # 2. 每根骨的权重总量、子树权重（只沿没映射的骨往下累加）
    wsum = [0.0] * len(bones)
    for v in model.vertices:
        for b, w in zip(v.bones, v.weights):
            if 0 <= b < len(bones) and 0 < w < math.inf:
                wsum[b] += w
    sub = {}

    def subtree_val(i):
        if i not in sub:
            order, stack = [], [i]
            while stack:
                j = stack.pop()
                order.append(j)
                stack.extend(k for k in kids[j] if owner[k] is None and k not in sub)
            for j in reversed(order):
                sub[j] = wsum[j] + sum(sub[k] for k in kids[j] if owner[k] is None)
        return sub[i]

    # 3. 装饰链：没映射骨的子树，沿权重最大的孩子走成一条链，其余孩子另起一条
    roots = [i for i, b in enumerate(bones) if owner[i] is None and (b.parent < 0 or owner[b.parent] is not None)]
    chains, queue = [], deque(roots)
    while queue:
        root = queue.popleft()
        if subtree_val(root) <= 0:
            continue
        path, cur = [], root
        while cur is not None:
            path.append(cur)
            nxt = sorted((k for k in kids[cur] if owner[k] is None and subtree_val(k) > 0), key=lambda k: (-subtree_val(k), k))
            queue.extend(nxt[1:])
            cur = nxt[0] if nxt else None
        weighted = [b for b in path if wsum[b] > 0]
        if weighted:
            chains.append({'root': root, 'path': path, 'weighted': weighted, 'weight': sum(wsum[b] for b in path), 'anchor': anchor(root)})
    # 挂在骨盆、腿上的链（裙摆、腰饰）先分配装饰骨：它们刚性跟随骨盆时，腿一动就会穿出裙子；
    # 头发刚性跟随头部只是少了摆动，不会穿模。同组内按权重排序。
    chains.sort(key=lambda c: (c['anchor'] not in LOWER_ANCHORS, -c['weight'], c['root']))

    target_of = [owner[i] for i in range(len(bones))]
    xf_for_name = {}
    decor, report_chains, rigid, used, names = [], [], [], 0, set()
    for c in chains:
        want = min(segments, len(c['weighted']), max_decor - used)
        if want <= 0:
            rigid.append(bones[c['root']].name)
            for b in c['path']:
                target_of[b] = c['anchor']
            continue
        m = len(c['weighted'])
        keep = sorted({k * m // want for k in range(want)})
        ax = xf_of(c['anchor'])
        heads = [ax.point(point(bones[c['weighted'][j]].pos)) for j in keep]
        tip = ax.point(point(bone_tail(model, c['weighted'][-1])))
        pts, kept = [heads[0]], [keep[0]]
        for j, h in zip(keep[1:], heads[1:]):
            if _len(_sub(h, pts[-1])) >= 0.005:
                pts.append(h)
                kept.append(j)
        while len(pts) > 1 and _len(_sub(tip, pts[-1])) < 0.005:
            pts.pop()
            kept.pop()
        if _len(_sub(tip, pts[-1])) < 0.005:
            tip = _add(pts[-1], (0.0, 0.0, -0.02))
        pts.append(tip)
        base = _ascii(bones[c['root']].name) or 'c%d' % c['root']
        name, n = base, 2
        while name in names:
            name, n = '%s_%d' % (base, n), n + 1
        names.add(name)
        bone_names = ['decor_%s_%d' % (name, k + 1) for k in range(len(kept))]
        pos_in = {b: j for j, b in enumerate(c['weighted'])}
        for b in c['path']:
            j = pos_in.get(b, 0)
            seg = max(k for k, start in enumerate(kept) if start <= j) if j >= kept[0] else 0
            target_of[b] = bone_names[seg]
        for bn in bone_names:
            xf_for_name[bn] = ax
        decor.append(DecorChain(name, c['anchor'], pts, [bones[b].name for b in c['path']]))
        report_chains.append({'name': name, 'parent': c['anchor'], 'pmx': [bones[b].name for b in c['path']], 'kept': len(kept), 'weight': round(c['weight'], 3)})
        used += len(kept)
    for i in range(len(bones)):
        if target_of[i] is None:
            target_of[i] = anchor(i)

    def xf_by_name(n):
        return xf_for_name.get(n) or xf_of(n)

    # 4. 顶点
    positions, normals, weights = [], [], []
    for v in model.vertices:
        p, nrm = point(v.pos), to_blender(v.normal)
        acc, out_p, out_n = {}, (0.0, 0.0, 0.0), (0.0, 0.0, 0.0)
        for b, w in zip(v.bones, v.weights):
            if not (0 <= b < len(bones) and 0 < w < math.inf):
                continue
            t = target_of[b]
            x = xf_by_name(t)
            out_p = _add(out_p, _mul(x.point(p), w))
            out_n = _add(out_n, _mul(x.normal(nrm), w))
            acc[t] = acc.get(t, 0.0) + w
        total = sum(acc.values())
        if total <= 0:
            out_p, out_n, acc, total = xf_of('pelvis').point(p), xf_of('pelvis').normal(nrm), {'pelvis': 1.0}, 1.0
        else:
            out_p = _mul(out_p, 1.0 / total)
        top = sorted(acc.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        s = sum(w for _, w in top)
        positions.append(out_p)
        normals.append(_unit(out_n) if _len(out_n) > 1e-12 else (0.0, 0.0, 1.0))
        weights.append([(n, w / s) for n, w in top])
    report = {'scale': round(scale, 6), 'clamped': clamped, 'chains': report_chains, 'rigid': rigid, 'decorBones': used}
    return FitResult(positions, normals, weights, decor, report)
