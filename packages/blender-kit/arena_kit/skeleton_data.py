import json
import os

KIT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load(name):
    with open(os.path.join(KIT_DIR, name), encoding='utf-8') as fh:
        return json.load(fh)


# S6 冻结前默认使用 v1，只有显式选择 v2 的构建才使用新表。
SKELETON_V1 = _load('skeleton.json')
SKELETON_V2 = _load('skeleton-v2.json')
_TABLES = {table['id']: table for table in (SKELETON_V1, SKELETON_V2)}
SKELETON = _TABLES[os.environ.get('ARENA_SKELETON', SKELETON_V1['id'])]


def get_skeleton(version=None):
    """供离线对照测试使用，不改变当前构建选择。"""
    if version is None:
        return SKELETON
    key = {'v1': SKELETON_V1['id'], 'v2': SKELETON_V2['id']}.get(version, version)
    if key not in _TABLES:
        raise ValueError('未知骨架版本：%s' % version)
    return _TABLES[key]
