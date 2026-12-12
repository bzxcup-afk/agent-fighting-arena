"""测试用：合成 PMX 2.0 写出器与一个最小的人形模型（MMD 坐标：Y 向上、面朝 -Z、角色左手在 +X，1 单位 ≈ 8 cm）。"""
import math
import struct

from arena_kit.pmx import PmxBone, PmxMaterial, PmxModel, PmxVertex


def write_pmx(model, path, encoding=0, index_size=4, version=2.0):
    enc = 'utf-16-le' if encoding == 0 else 'utf-8'
    out = bytearray()

    def pack(fmt, *v):
        out.extend(struct.pack('<' + fmt, *v))

    def txt(s):
        b = s.encode(enc)
        pack('i', len(b))
        out.extend(b)

    sidx = {1: 'b', 2: 'h', 4: 'i'}[index_size]
    vidx = {1: 'B', 2: 'H', 4: 'i'}[index_size]
    out.extend(b'PMX ')
    pack('f', version)
    pack('B', 8)
    pack('8B', encoding, 0, index_size, index_size, index_size, index_size, index_size, index_size)
    for s in (model.name, '', '', ''):
        txt(s)
    pack('i', len(model.vertices))
    for v in model.vertices:
        pack('3f', *v.pos); pack('3f', *v.normal); pack('2f', *v.uv)
        pack('B', v.kind)
        if v.kind == 0:
            pack(sidx, v.bones[0])
        elif v.kind in (1, 3):
            pack(sidx + sidx + 'f', v.bones[0], v.bones[1], v.weights[0])
            if v.kind == 3:
                pack('9f', *([0.0] * 9))
        else:
            pack(sidx * 4 + '4f', *v.bones, *v.weights)
        pack('f', 1.0)
    pack('i', len(model.faces))
    for i in model.faces:
        pack(vidx, i)
    pack('i', len(model.textures))
    for t in model.textures:
        txt(t)
    pack('i', len(model.materials))
    for m in model.materials:
        txt(m.name); txt('')
        pack('4f', *m.diffuse); pack('3f', 0, 0, 0); pack('f', 5.0); pack('3f', 0.5, 0.5, 0.5)
        pack('B', 0); pack('4f', 0, 0, 0, 1); pack('f', 1.0)
        pack(sidx, m.texture); pack(sidx, -1); pack('B', 0); pack('B', 1); pack('B', 0)
        txt('')
        pack('i', m.triangles * 3)
    pack('i', len(model.bones))
    for b in model.bones:
        txt(b.name); txt('')
        pack('3f', *b.pos); pack(sidx, b.parent); pack('i', 0)
        flags = 0x0002 | 0x0008 | 0x0010 | (0x0001 if b.tail_bone >= 0 else 0)
        pack('H', flags)
        if b.tail_bone >= 0:
            pack(sidx, b.tail_bone)
        else:
            pack('3f', *b.tail_offset)
    for _ in range(4):  # 表情、显示枠、刚体、关节都为 0
        pack('i', 0)
    with open(path, 'wb') as fh:
        fh.write(bytes(out))


def _add(bones, name, parent, pos, tail=(0.0, -1.0, 0.0)):
    bones.append(PmxBone(name, -1 if parent is None else [b.name for b in bones].index(parent), tuple(pos), -1, tail))


def humanoid_model(arm_angle=35.0, hair=4):
    """骨架近似标准体型：首 18 单位（1.44 m）；手臂外展 arm_angle 度；头后一条 hair 节的发束 kami1..。每根骨头头部放一个 BDEF1 顶点。"""
    bones = []
    _add(bones, 'センター', None, (0, 8, 0))
    _add(bones, '下半身', 'センター', (0, 12, 0))
    _add(bones, '上半身', 'センター', (0, 12.5, 0))
    _add(bones, '上半身2', '上半身', (0, 14.5, 0))
    _add(bones, '首', '上半身2', (0, 18, 0))
    _add(bones, '頭', '首', (0, 19.2, 0))
    s, c = math.sin(math.radians(arm_angle)), math.cos(math.radians(arm_angle))
    for jp, g in (('左', 1), ('右', -1)):
        x0, y0 = 2.2 * g, 17.5
        pts = [(x0 + g * s * d, y0 - c * d, 0) for d in (0, 3.75, 7.0, 8.0)]
        _add(bones, jp + '肩', '上半身2', (0.8 * g, 17.6, 0))
        _add(bones, jp + '腕', jp + '肩', pts[0])
        _add(bones, jp + '腕捩', jp + '腕', ((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2, 0))
        _add(bones, jp + 'ひじ', jp + '腕', pts[1])
        _add(bones, jp + '手首', jp + 'ひじ', pts[2])
        _add(bones, jp + '中指１', jp + '手首', pts[3])
        _add(bones, jp + '足', '下半身', (1.25 * g, 11.9, 0))
        _add(bones, jp + 'ひざ', jp + '足', (1.25 * g, 6.5, 0))
        _add(bones, jp + '足首', jp + 'ひざ', (1.25 * g, 1.25, 0))
        _add(bones, jp + 'つま先', jp + '足首', (1.25 * g, 0.25, -1.5))
    prev = '頭'
    for i in range(hair):
        _add(bones, 'kami%d' % (i + 1), prev, (0, 20 - 2 * i, 1.0 + 0.1 * i))
        prev = 'kami%d' % (i + 1)
    verts = [PmxVertex(b.pos, (0.0, 0.0, -1.0), (0.25, 0.75), (i,), (1.0,), 0) for i, b in enumerate(bones)]
    faces = [0, 1, 2, 3, 4, 5]
    return PmxModel('synthetic', verts, faces, ['tex\\skin.png'], [PmxMaterial('身体', (1.0, 1.0, 1.0, 1.0), 0, 2)], bones)
