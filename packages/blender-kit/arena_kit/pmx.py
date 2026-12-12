"""PMX 2.0 / 2.1 解析（纯 Python，不依赖 bpy）。只读导入要用的部分：顶点、面、贴图、材质、骨骼。
坐标保持 PMX 原样（左手系、Y 向上、MMD 单位），换算在 pmx_fit.py 里做。"""
import struct
from dataclasses import dataclass


@dataclass
class PmxVertex:
    pos: tuple
    normal: tuple
    uv: tuple
    bones: tuple
    weights: tuple
    kind: int


@dataclass
class PmxMaterial:
    name: str
    diffuse: tuple
    texture: int
    triangles: int


@dataclass
class PmxBone:
    name: str
    parent: int
    pos: tuple
    tail_bone: int
    tail_offset: tuple


@dataclass
class PmxModel:
    name: str
    vertices: list
    faces: list
    textures: list
    materials: list
    bones: list


class _Reader:
    def __init__(self, data):
        self.d, self.p = data, 0

    def read(self, fmt):
        start = self.p
        self.skip(struct.calcsize('<' + fmt))
        return struct.unpack_from('<' + fmt, self.d, start)

    def one(self, fmt):
        return self.read(fmt)[0]

    def skip(self, n):
        if not 0 <= n <= len(self.d) - self.p:
            raise ValueError('PMX 数据长度无效（偏移 %d）' % self.p)
        self.p += n

    def count(self):
        n = self.one('i')
        if not 0 <= n <= len(self.d) - self.p:
            raise ValueError('PMX 元素数量无效（偏移 %d）' % self.p)
        return n

    def text(self, codec):
        size = self.count()
        start = self.p
        self.skip(size)
        try:
            return self.d[start:self.p].decode(codec)
        except UnicodeDecodeError as error:
            raise ValueError('PMX 文字编码无效（偏移 %d）' % start) from error


def read_pmx(path):
    with open(path, 'rb') as fh:
        r = _Reader(fh.read())
    if r.d[:4] != b'PMX ':
        raise ValueError('%s 不是 PMX 文件' % path)
    r.skip(4)
    version = r.one('f')
    if not any(abs(version - allowed) < 1e-6 for allowed in (2.0, 2.1)):
        raise ValueError('只支持 PMX 2.0 / 2.1，收到 %s' % version)
    n = r.one('B')
    if n < 8:
        raise ValueError('PMX 文件头缺少全局设置')
    g = r.read('%dB' % n)
    enc, addv, vis, tis, _, bis = g[:6]
    codec = 'utf-16-le' if enc == 0 else 'utf-8'
    sidx = {1: 'b', 2: 'h', 4: 'i'}
    if enc not in (0, 1) or addv > 4 or any(size not in sidx for size in g[2:8]):
        raise ValueError('PMX 文件头的编码、附加 UV 数量或索引宽度无效')
    vfmt = {1: 'B', 2: 'H', 4: 'I'}[vis]
    tfmt, bfmt = sidx[tis], sidx[bis]

    def text():
        return r.text(codec)

    name = text()
    for _ in range(3):
        text()
    vertices = []
    for _ in range(r.count()):
        pos, normal, uv = r.read('3f'), r.read('3f'), r.read('2f')
        r.skip(16 * addv)
        kind = r.one('B')
        if kind == 0:
            bones, weights = (r.one(bfmt),), (1.0,)
        elif kind in (1, 3):
            b1, b2, w = r.read(bfmt + bfmt + 'f')
            bones, weights = (b1, b2), (w, 1.0 - w)
            if kind == 3:
                r.skip(36)
        elif kind in (2, 4):
            v = r.read(bfmt * 4 + '4f')
            bones, weights = tuple(v[:4]), tuple(v[4:])
        else:
            raise ValueError('未知的顶点权重类型 %d' % kind)
        r.skip(4)
        vertices.append(PmxVertex(pos, normal, uv, bones, weights, kind))
    count = r.count()
    if count % 3 or count > (len(r.d) - r.p) // vis:
        raise ValueError('PMX 三角面索引数量无效')
    faces = list(r.read('%d%s' % (count, vfmt)))
    if any(index >= len(vertices) for index in faces):
        raise ValueError('PMX 三角面使用了不存在的顶点')
    textures = [text() for _ in range(r.count())]
    materials = []
    for _ in range(r.count()):
        mname = text()
        text()
        diffuse = r.read('4f')
        r.skip(12 + 4 + 12 + 1 + 16 + 4)
        tex = r.one(tfmt)
        r.skip(tis + 1)
        shared = r.one('B')
        r.skip(1 if shared else tis)
        text()
        indices = r.one('i')
        if indices < 0 or indices % 3:
            raise ValueError('PMX 材质「%s」的三角面索引数量无效' % mname)
        materials.append(PmxMaterial(mname, diffuse, tex, indices // 3))
    if sum(m.triangles for m in materials) * 3 != len(faces):
        raise ValueError('PMX 材质登记的三角面数量与实际数量不一致')
    bones = []
    for _ in range(r.count()):
        bname = text()
        text()
        pos = r.read('3f')
        parent = r.one(bfmt)
        r.skip(4)
        flags = r.one('H')
        if flags & 0x0001:
            tail_bone, tail_offset = r.one(bfmt), (0.0, 0.0, 0.0)
        else:
            tail_bone, tail_offset = -1, r.read('3f')
        if flags & 0x0300:
            r.skip(bis + 4)
        if flags & 0x0400:
            r.skip(12)
        if flags & 0x0800:
            r.skip(24)
        if flags & 0x2000:
            r.skip(4)
        if flags & 0x0020:
            r.skip(bis + 8)
            for _ in range(r.count()):
                r.skip(bis)
                if r.one('B'):
                    r.skip(24)
        bones.append(PmxBone(bname, parent, pos, tail_bone, tail_offset))
    _validate_hierarchy(bones)
    return PmxModel(name, vertices, faces, textures, materials, bones)


def _validate_hierarchy(bones):
    for bone in bones:
        if not (-1 <= bone.parent < len(bones) and -1 <= bone.tail_bone < len(bones)):
            raise ValueError('PMX 骨骼「%s」的父骨或尾端索引无效' % bone.name)
    checked = set()
    for i in range(len(bones)):
        branch = set()
        while i >= 0 and i not in checked:
            if i in branch:
                raise ValueError('PMX 骨骼「%s」的父骨形成循环' % bones[i].name)
            branch.add(i)
            i = bones[i].parent
        checked.update(branch)


def bone_tail(model, i):
    """骨骼尾端位置（PMX 坐标）：指向另一根骨头的用那根骨头的头部，否则用偏移。"""
    b = model.bones[i]
    if b.tail_bone >= 0:
        return tuple(model.bones[b.tail_bone].pos)
    return tuple(b.pos[k] + b.tail_offset[k] for k in range(3))
