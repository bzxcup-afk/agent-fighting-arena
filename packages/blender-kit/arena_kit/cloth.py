"""蒙皮衣物积木：连续网格 + 顶点组权重，跟着骨骼变形。判定不受影响（只由骨骼和 moves.json 决定）。"""
import math

import bmesh
import bpy
from mathutils import Vector

from .skeleton import armature
from .state import STATE


def _frame(d):
    d = d.normalized()
    a = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
    u = d.cross(a).normalized()
    return u, d.cross(u).normalized()


def _skinned_object(name, bm, material, groups):
    """bm 的顶点顺序与 groups[i]（{骨骼名: 权重}）一一对应。"""
    arm = armature()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    if material is not None:
        mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.parent_type = 'OBJECT'
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    vgs = {}
    for i, g in enumerate(groups):
        for bone, w in g.items():
            if w <= 0:
                continue
            if bone not in vgs:
                vgs[bone] = obj.vertex_groups.new(name=bone)
            vgs[bone].add([i], w, 'REPLACE')
    STATE['parts'] += 1
    return obj


def _resolution(segments, rings):
    if type(segments) is not int or segments < 3 or type(rings) is not int or rings < 1:
        raise ValueError('衣物网格的 segments 要是至少 3 的整数，rings 要是至少 1 的整数')


def _uv_tube(bm, rows, segments, reverse=False):
    """rows：每环的顶点列表；给侧面建面并写 UV（u 沿圆周、v 沿长度）。"""
    uv = bm.loops.layers.uv.new('UVMap')
    n = len(rows) - 1
    for i in range(n):
        for k in range(segments):
            k2 = (k + 1) % segments
            verts = (rows[i][k], rows[i][k2], rows[i + 1][k2], rows[i + 1][k])
            coords = ((k, i), (k + 1, i), (k + 1, i + 1), (k, i + 1))
            # 裙摆沿 -Z 向下且环按逆时针生成，反转绕向让法线朝外。
            order = (0, 3, 2, 1) if reverse else (0, 1, 2, 3)
            f = bm.faces.new(tuple(verts[j] for j in order))
            for loop, j in zip(f.loops, order):
                a, b = coords[j]
                loop[uv].uv = (a / segments, b / n)


def add_sleeve(bones, radii, material=None, segments=12, rings=6, blend=0.2, name=None):
    """蒙皮袖管 / 裤管：沿父子相连的骨骼链（如 ['upperArm_L', 'foreArm_L']）生成一条连续管子，关节处权重渐变，
    弯肘、屈膝时网格连续变形而不是两段硬块。radii 是起点、每个中间关节、终点的半径（长度 = 骨骼数 + 1），之间线性插值。
    blend 是关节两侧权重渐变的总宽度（占骨骼长度的比例）。自带 UV 和平滑着色，计 1 个部件；返回 Blender 对象。"""
    _resolution(segments, rings)
    arm = armature()
    if not bones:
        raise ValueError('kit.add_sleeve：bones 至少要有一根骨骼')
    for b in bones:
        if b not in arm.data.bones:
            raise ValueError('kit.add_sleeve：骨架里没有 %s（翅膀、尾巴要先在 manifest.json 的 body 里启用）' % b)
    for a, b in zip(bones, bones[1:]):
        parent = arm.data.bones[b].parent
        if parent is None or parent.name != a:
            raise ValueError('kit.add_sleeve：骨骼要父子相连，%s 的父骨骼不是 %s' % (b, a))
    if len(radii) != len(bones) + 1:
        raise ValueError('kit.add_sleeve：radii 需要 %d 个（起点、每个中间关节、终点）' % (len(bones) + 1))
    if any(not math.isfinite(r) or r <= 0 for r in radii):
        raise ValueError('kit.add_sleeve：半径必须大于 0')
    if not 0 <= blend <= 1:
        raise ValueError('kit.add_sleeve：blend 要在 0–1 之间')
    # 网格与骨架共用局部坐标。head_local / tail_local 已包含体型缩放。
    pts = [arm.data.bones[b].head_local for b in bones] + [arm.data.bones[bones[-1]].tail_local]
    directions = [b - a for a, b in zip(pts, pts[1:])]
    if any(d.length <= 1e-6 for d in directions):
        raise ValueError('kit.add_sleeve：相邻骨骼的接点不能重合')
    directions = [d.normalized() for d in directions]
    bm = bmesh.new()
    rows, groups = [], []
    half = blend / 2
    u, v = _frame(directions[0])
    for bi, bone in enumerate(bones):
        p0, p1 = pts[bi], pts[bi + 1]
        direction = directions[bi]
        if bi:
            # 沿骨链传递环的方向，避免相邻骨骼各取一个基准轴导致袖管扭转。
            u = directions[bi - 1].rotation_difference(direction) @ u
            v = direction.cross(u)
        first = 0 if bi == 0 else 1  # 中间关节那一环只建一次
        for j in range(first, rings + 1):
            s = j / rings
            c = p0.lerp(p1, s)
            r = radii[bi] + (radii[bi + 1] - radii[bi]) * s
            w = {bone: 1.0}
            if half > 0 and s > 1 - half and bi + 1 < len(bones):
                t = (s - (1 - half)) / blend
                w = {bone: 1 - t, bones[bi + 1]: t}
            elif half > 0 and s < half and bi > 0:
                t = (half - s) / blend
                w = {bone: 1 - t, bones[bi - 1]: t}
            if s == 1 and bi + 1 < len(bones):
                w = {bone: 0.5, bones[bi + 1]: 0.5} if half > 0 else {bones[bi + 1]: 1.0}
            ring_u, ring_v = u, v
            if j == rings and bi + 1 < len(bones):
                tangent = direction + directions[bi + 1]
                if tangent.length > 1e-6:
                    tangent.normalize()
                    ring_u = direction.rotation_difference(tangent) @ u
                    ring_v = tangent.cross(ring_u)
            row = []
            for k in range(segments):
                a = 2 * math.pi * k / segments
                row.append(bm.verts.new(c + r * (math.cos(a) * ring_u + math.sin(a) * ring_v)))
                groups.append(w)
            rows.append(row)
    _uv_tube(bm, rows, segments)
    return _skinned_object(name or 'sleeve_%s' % bones[0], bm, material, groups)


def add_skirt(top, bottom, length, material=None, segments=24, rings=8, depth=0.8, follow=0.8, name=None):
    """蒙皮下摆 / 长袍下摆：从骨盆高度往下垂 length 米，顶部半径 top、底部半径 bottom（左右方向；前后乘 depth）。
    越往下越跟着同侧大腿走（底部跟随比例 follow），抬腿、踢腿时下摆随腿摆动，而不是被腿穿过。
    自带 UV 和平滑着色，计 1 个部件；返回 Blender 对象。"""
    _resolution(segments, rings)
    if any(not math.isfinite(x) or x <= 0 for x in (top, bottom, length, depth)):
        raise ValueError('kit.add_skirt：top、bottom、length、depth 都要大于 0')
    if not 0 <= follow <= 1:
        raise ValueError('kit.add_skirt：follow 要在 0–1 之间')
    arm = armature()
    p = arm.data.bones['pelvis'].head_local
    bm = bmesh.new()
    rows, groups = [], []
    for i in range(rings + 1):
        t = i / rings
        r = top + (bottom - top) * t
        z = p.z - length * t
        row = []
        for k in range(segments):
            a = 2 * math.pi * k / segments
            row.append(bm.verts.new((p.x + r * depth * math.cos(a), p.y + r * math.sin(a), z)))
            left = (1 + math.sin(a)) / 2
            lw, rw = t * follow * left, t * follow * (1 - left)
            groups.append({'pelvis': 1 - t * follow, 'thigh_L': lw, 'thigh_R': rw})
        rows.append(row)
    _uv_tube(bm, rows, segments, reverse=True)
    return _skinned_object(name or 'skirt', bm, material, groups)
