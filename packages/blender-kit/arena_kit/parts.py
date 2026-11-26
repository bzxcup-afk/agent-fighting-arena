import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from .skeleton import armature
from .state import STATE

SHAPES = ('box', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'lathe', 'extrude')


def material(name, color=(0.8, 0.8, 0.8), alpha=1.0, metallic=0.0, roughness=0.5,
             emissive=(0.0, 0.0, 0.0), emissive_strength=0.0):
    """只用 glTF 能导出的 Principled BSDF 参数。"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Emission Color'].default_value = (emissive[0], emissive[1], emissive[2], 1.0)
    bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if alpha < 1.0:
        m.surface_render_method = 'BLENDED'
    return m


def _need(size, n, shape):
    if size is None or len(size) != n:
        raise ValueError('%s 的 size 需要 %d 个数' % (shape, n))


def _sphere(bm, r, segments, z=0.0):
    res = bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(4, segments // 2), radius=r)
    if z:
        bmesh.ops.translate(bm, vec=(0.0, 0.0, z), verts=res['verts'])
    return res['verts']


def _shape(shape, size, segments, profile, depth):
    if shape not in SHAPES:
        raise ValueError('未知形状 %s，可选：%s' % (shape, ', '.join(SHAPES)))
    bm = bmesh.new()
    if shape == 'box':
        _need(size, 3, shape)
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    elif shape == 'sphere':
        _need(size, 3, shape)
        _sphere(bm, 1.0, segments)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    elif shape in ('cylinder', 'cone'):
        _need(size, 2, shape)
        r, h = size
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r,
                              radius2=r if shape == 'cylinder' else 0.0, depth=h)
    elif shape == 'capsule':
        _need(size, 2, shape)
        r, length = size
        bmesh.ops.create_cone(bm, cap_ends=False, segments=segments, radius1=r, radius2=r, depth=length)
        _sphere(bm, r, segments, -length / 2)
        _sphere(bm, r, segments, length / 2)
    elif shape == 'torus':
        _need(size, 2, shape)
        big, small = size
        n2 = max(6, segments // 2)
        rows = []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            row = []
            for j in range(n2):
                b = 2 * math.pi * j / n2
                rr = big + small * math.cos(b)
                row.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), small * math.sin(b))))
            rows.append(row)
        for i in range(segments):
            for j in range(n2):
                i2, j2 = (i + 1) % segments, (j + 1) % n2
                bm.faces.new((rows[i][j], rows[i2][j], rows[i2][j2], rows[i][j2]))
    elif shape == 'lathe':
        if not profile or len(profile) < 2:
            raise ValueError('lathe 需要至少 2 个 (半径, 高度) 轮廓点')
        verts = [bm.verts.new((r, 0.0, z)) for r, z in profile]
        edges = [bm.edges.new((verts[k], verts[k + 1])) for k in range(len(verts) - 1)]
        bmesh.ops.spin(bm, geom=verts + edges, cent=(0.0, 0.0, 0.0), axis=(0.0, 0.0, 1.0),
                       dvec=(0.0, 0.0, 0.0), angle=2 * math.pi, steps=segments, use_duplicate=False)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    elif shape == 'extrude':
        if not profile or len(profile) < 3:
            raise ValueError('extrude 需要至少 3 个 (x, z) 轮廓点')
        face = bm.faces.new([bm.verts.new((x, -depth / 2, z)) for x, z in profile])
        res = bmesh.ops.extrude_face_region(bm, geom=[face])
        moved = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(0.0, depth, 0.0), verts=moved)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
              segments=16, profile=None, depth=0.05):
    """创建一个挂在骨骼上的部件（不计入作者部件数）。"""
    obj = armature()
    if bone not in obj.data.bones:
        raise ValueError('未知骨骼 %s' % bone)
    bm = _shape(shape, size, segments, profile, depth)
    mesh = bpy.data.meshes.new(name or 'part_%s_%s' % (bone, shape))
    bm.to_mesh(mesh)
    bm.free()
    if material is not None:
        mesh.materials.append(material)
    part = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(part)
    head = obj.matrix_world @ obj.data.bones[bone].head_local
    rot = Euler([math.radians(a) for a in rotation], 'XYZ').to_matrix().to_4x4()
    part.parent = obj
    part.parent_type = 'BONE'
    part.parent_bone = bone
    bpy.context.view_layer.update()
    part.matrix_world = Matrix.Translation(head + Vector(offset)) @ rot
    return part


def add_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
             segments=16, profile=None, depth=0.05):
    """作者部件：挂在 bone 上，offset 按骨架轴向从骨骼头部量起。"""
    part = make_part(bone, shape, size, offset, rotation, material, name, segments, profile, depth)
    STATE['parts'] += 1
    return part
