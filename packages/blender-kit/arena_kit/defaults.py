from .body import STANDARD, scale_skeleton
from .parts import make_part, material
from .state import STATE

COMMON = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand', 'block_crouch',
          'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win']


def pose_with(base, **over):
    """复制一套姿势，并整体替换 over 中列出的骨骼。"""
    out = {k: dict(v) for k, v in base.items()}
    for k, v in over.items():
        out[k] = dict(v)
    return out


ARMS_GUARD = {'upperArm_R': {'pitch': 35}, 'foreArm_R': {'pitch': 95},
              'upperArm_L': {'pitch': 20}, 'foreArm_L': {'pitch': 100}}
STANCE = pose_with(ARMS_GUARD,
                   thigh_L={'pitch': 20}, shin_L={'pitch': -30},
                   thigh_R={'pitch': -10}, shin_R={'pitch': -15},
                   pelvis={'loc': (0.0, 0.0, -0.04)})
CROUCH = pose_with(ARMS_GUARD,
                   pelvis={'loc': (0.0, 0.0, -0.35)}, spine={'pitch': 15},
                   thigh_L={'pitch': 75}, shin_L={'pitch': -120},
                   thigh_R={'pitch': 60}, shin_R={'pitch': -110})
_BLOCK_ARMS = {'upperArm_R': {'pitch': 60}, 'foreArm_R': {'pitch': 110},
               'upperArm_L': {'pitch': 55}, 'foreArm_L': {'pitch': 115}}
BLOCK = pose_with(STANCE, **_BLOCK_ARMS)
BLOCK_LOW = pose_with(CROUCH, **_BLOCK_ARMS)
HURT = pose_with(STANCE, spine={'pitch': -20}, head={'pitch': -15}, upperArm_R={'pitch': 10}, upperArm_L={'pitch': 5})
DOWN = {'pelvis': {'pitch': -85, 'loc': (0.0, 0.0, -0.8)}, 'upperArm_R': {'pitch': 30}, 'upperArm_L': {'pitch': 30}}
TUCK = pose_with(ARMS_GUARD, thigh_L={'pitch': 80}, shin_L={'pitch': -110}, thigh_R={'pitch': 60}, shin_R={'pitch': -100})
REACH = pose_with(STANCE, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 85}, foreArm_L={'pitch': 0})
PULL = pose_with(STANCE, spine={'pitch': -10}, upperArm_R={'pitch': 30}, foreArm_R={'pitch': 60}, upperArm_L={'pitch': 30}, foreArm_L={'pitch': 60})
WIN = pose_with(STANCE, upperArm_R={'pitch': 170}, foreArm_R={'pitch': 0}, head={'pitch': -10})


def _stride(deg):
    return pose_with(ARMS_GUARD, thigh_L={'pitch': deg}, shin_L={'pitch': -20},
                     thigh_R={'pitch': -deg}, shin_R={'pitch': -20})


def _lean(deg):
    return pose_with(STANCE, spine={'pitch': deg}, chest={'pitch': deg / 2})


DEFAULT_ACTIONS = {
    'idle': (60, [(1, STANCE), (30, pose_with(STANCE, chest={'pitch': 3})), (60, STANCE)]),
    'walk_f': (30, [(1, _stride(20)), (15, _stride(-20)), (30, _stride(20))]),
    'walk_b': (30, [(1, _stride(-20)), (15, _stride(20)), (30, _stride(-20))]),
    'crouch': (20, [(1, CROUCH), (20, CROUCH)]),
    'jump': (30, [(1, TUCK), (30, TUCK)]),
    'dash_f': (18, [(1, _lean(15)), (18, _lean(15))]),
    'dash_b': (20, [(1, _lean(-15)), (20, _lean(-15))]),
    'block_stand': (10, [(1, BLOCK), (10, BLOCK)]),
    'block_crouch': (10, [(1, BLOCK_LOW), (10, BLOCK_LOW)]),
    'hitstun': (20, [(1, HURT), (20, STANCE)]),
    'knockdown': (40, [(1, HURT), (10, DOWN), (40, DOWN)]),
    'wakeup': (20, [(1, DOWN), (20, STANCE)]),
    'throw': (30, [(1, STANCE), (8, REACH), (20, PULL), (30, STANCE)]),
    'thrown': (30, [(1, HURT), (30, HURT)]),
    'win': (60, [(1, STANCE), (20, WIN), (60, WIN)]),
}

# 默认人偶：(骨骼, 形状, 尺寸, 偏移)
_BODY = [
    ('pelvis', 'box', (0.30, 0.22, 0.16), (0.0, 0.0, 0.04)),
    ('spine', 'box', (0.26, 0.20, 0.20), (0.0, 0.0, 0.10)),
    ('chest', 'box', (0.34, 0.24, 0.22), (0.0, 0.0, 0.10)),
    ('neck', 'cylinder', (0.05, 0.10), (0.0, 0.0, 0.05)),
    ('head', 'sphere', (0.11, 0.10, 0.12), (0.0, 0.0, 0.10)),
]
for _s in ('L', 'R'):
    _BODY += [
        ('upperArm_' + _s, 'capsule', (0.05, 0.25), (0.0, 0.0, -0.15)),
        ('foreArm_' + _s, 'capsule', (0.045, 0.20), (0.0, 0.0, -0.13)),
        ('hand_' + _s, 'box', (0.06, 0.08, 0.09), (0.0, 0.0, -0.05)),
        ('thigh_' + _s, 'capsule', (0.07, 0.30), (0.0, 0.0, -0.215)),
        ('shin_' + _s, 'capsule', (0.055, 0.30), (0.0, 0.0, -0.21)),
        ('foot_' + _s, 'box', (0.16, 0.08, 0.05), (0.07, 0.0, -0.05)),
    ]


def _ratios():
    body = STATE.get('body') or STANDARD
    std = {b['name']: b for b in scale_skeleton(STANDARD)}
    cur = {b['name']: b for b in scale_skeleton(body)}
    def length(b):
        return max(1, sum((b['tail'][i] - b['head'][i]) ** 2 for i in range(3)) ** 0.5)
    return {n: length(cur[n]) / length(std[n]) for n in std}


def use_default_body(split_shoes=False):
    """套上默认人偶（灰色几何体），并标记"未自制外形"。"""
    grey = material('default_body', color=(0.55, 0.56, 0.6), roughness=0.7)
    ratios = _ratios()
    h = (STATE['body'] or STANDARD)['height'] / 1000
    for bone, shape, size, offset in _BODY:
        if split_shoes and bone.startswith('foot_'):
            toe = 'toe_' + bone[-1]
            if toe not in ratios:
                raise ValueError('分段鞋需要 v2 骨架')
            make_part(toe, 'box', (.04*h, .08*h, .04*h), offset=(.02*h, 0, 0),
                      material=grey, name='default_' + toe)
            size, offset = (.13, .08, .08), (.055, 0, -.06)
        k = ratios[bone]
        axis = 1 if shape in ('capsule', 'cylinder') else 2
        size = tuple(v * (k if i == axis else h) for i, v in enumerate(size))
        offset = (offset[0] * h, offset[1] * h, offset[2] * k)
        make_part(bone, shape, size, offset=offset, material=grey, name='default_%s' % bone)
    STATE['default_body'] = True
