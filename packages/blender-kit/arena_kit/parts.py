import math
import re

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from .skeleton import armature
from .state import STATE

SHAPES = ('box', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'lathe', 'extrude')
UV_PROJECTIONS = ('box', 'cylinder', 'sphere')


def material(name, color=(0.8, 0.8, 0.8), alpha=1.0, metallic=0.0, roughness=0.5,
             emissive=(0.0, 0.0, 0.0), emissive_strength=0.0, base_color_map=None,
             normal_map=None, normal_strength=1.0, roughness_map=None):
    """设置可导出到 glTF 的 Principled BSDF 参数。
    base_color_map 替代 color。normal_map 和 roughness_map 必须是 Non-Color；
    粗糙度取 G 通道，normal_strength 调节法线贴图强度。
    贴图须配 UV：add_sleeve / add_skirt 自带，add_part 可指定 uv='box'、'cylinder' 或 'sphere'。"""
    for label, image in (('base_color_map', base_color_map), ('normal_map', normal_map),
                         ('roughness_map', roughness_map)):
        if image is not None and not isinstance(image, bpy.types.Image):
            raise ValueError('kit.material：%s 要是 Blender 图像' % label)
        if image is not None and label == 'base_color_map' and image.colorspace_settings.name != 'sRGB':
            raise ValueError("kit.material：base_color_map 要用 sRGB 贴图（kit.texture 默认就是 sRGB），否则 Blender 预览和游戏里颜色不一致")
        if image is not None and label != 'base_color_map' and image.colorspace_settings.name != 'Non-Color':
            raise ValueError("kit.material：%s 要用 Non-Color 贴图（kit.normal_texture 或 kit.texture(..., color_space='Non-Color')）" % label)

    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Emission Color'].default_value = (emissive[0], emissive[1], emissive[2], 1.0)
    bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if alpha < 1.0:
        m.surface_render_method = 'BLENDED'

    def image_output(image):
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
        return node.outputs['Color']

    if base_color_map is not None:
        links.new(image_output(base_color_map), bsdf.inputs['Base Color'])
    if roughness_map is not None:
        channels = nodes.new('ShaderNodeSeparateColor')
        links.new(image_output(roughness_map), channels.inputs['Color'])
        links.new(channels.outputs['Green'], bsdf.inputs['Roughness'])
    if normal_map is not None:
        normal = nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value = normal_strength
        links.new(image_output(normal_map), normal.inputs['Color'])
        links.new(normal.outputs['Normal'], bsdf.inputs['Normal'])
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


_SIDE = re.compile(r'_(L|R)(?=_|$)')


def _twin(bone):
    if not _SIDE.search(bone):
        raise ValueError('kit.add_part：mirror=True 需要分左右的骨骼（名字带 _L / _R），%s 不是' % bone)
    return _SIDE.sub(lambda m: '_' + ('L' if m.group(1) == 'R' else 'R'), bone)


def _project_uv(bm, mode):
    """用部件自身坐标投影。镜像件沿用相同的纹理布局。"""
    layer = bm.loops.layers.uv.new('UVMap')
    lo = [min(v.co[i] for v in bm.verts) for i in range(3)]
    span = [max(max(v.co[i] for v in bm.verts) - lo[i], 1e-9) for i in range(3)]

    def norm(co, axis):
        return (co[axis] - lo[axis]) / span[axis]

    seam = 0.0
    if mode != 'box':
        angles = (math.atan2(v.co.y, v.co.x) for v in bm.verts if math.hypot(v.co.x, v.co.y) > 1e-9)
        # 接缝落在最接近负 X 的网格顶点，奇数段圆环也不会从面的中间切开。
        seam = min(angles, key=lambda a: math.pi - abs(a), default=math.pi)

    bm.normal_update()
    for face in bm.faces:
        axis = max(range(3), key=lambda i: abs(face.normal[i]))
        if mode == 'box' or (mode == 'cylinder' and abs(face.normal.z) > 0.999):
            u_axis, v_axis = (axis + 1) % 3, (axis + 2) % 3
            for loop in face.loops:
                co = loop.vert.co
                u = norm(co, u_axis)
                loop[layer].uv = (u if face.normal[axis] >= 0 else 1 - u, norm(co, v_axis))
            continue

        centre = face.calc_center_median()
        ref = (math.atan2(centre.y, centre.x) - seam) % math.tau
        for loop in face.loops:
            co = loop.vert.co
            angle = ref
            if math.hypot(co.x, co.y) > 1e-9:
                # 用面中心选定接缝的 0 或 1 侧。极点用中心方位，避免把三角面拉开。
                delta = math.atan2(co.y, co.x) - seam - ref
                angle += (delta + math.pi) % math.tau - math.pi
            u = min(1.0, max(0.0, angle / math.tau))
            if mode == 'cylinder':
                v = norm(co, 2)
            else:
                z = co.z / max(co.length, 1e-9)
                v = 1.0 - math.acos(min(1.0, max(-1.0, z))) / math.pi
            loop[layer].uv = (u, v)


def _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, mirrored, uv):
    obj = armature()
    if bone not in obj.data.bones:
        raise ValueError('未知骨骼 %s' % bone)
    if uv is not None and uv not in UV_PROJECTIONS:
        raise ValueError("uv 只能是 None、'box'、'cylinder' 或 'sphere'")
    bm = _shape(shape, size, segments, profile, depth)
    if uv is not None:
        _project_uv(bm, uv)
    if mirrored:
        bmesh.ops.scale(bm, vec=(1.0, -1.0, 1.0), verts=bm.verts)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    mesh = bpy.data.meshes.new(name or 'part_%s_%s' % (bone, shape))
    bm.to_mesh(mesh)
    bm.free()
    if material is not None:
        mesh.materials.append(material)
    part = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(part)
    head = obj.matrix_world @ obj.data.bones[bone].head_local
    rot = Euler([math.radians(a) for a in rotation], 'XYZ').to_matrix().to_4x4()
    off = Vector(offset)
    if mirrored:
        flip = Matrix.Diagonal((1.0, -1.0, 1.0, 1.0))
        rot = flip @ rot @ flip
        off = Vector((off.x, -off.y, off.z))
    part.parent = obj
    part.parent_type = 'BONE'
    part.parent_bone = bone
    bpy.context.view_layer.update()
    part.matrix_world = Matrix.Translation(head + off) @ rot
    return part


def make_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
              segments=16, profile=None, depth=0.05, smooth=False, uv=None):
    """创建一个挂在骨骼上的部件（不计入作者部件数）。着色和 UV 参数同 add_part。"""
    return _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, False, uv)


def add_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
             segments=16, profile=None, depth=0.05, smooth=False, mirror=False, uv=None):
    """作者部件：挂在 bone 上，offset 按骨架轴向从骨骼头部量起。smooth=True 平滑着色；
    mirror=True 在另一侧（_L↔_R）同时生成镜像件，返回 (本体, 镜像)，计 2 个部件。
    uv='box' | 'cylinder' | 'sphere' 生成 UV，配合 kit.material 的贴图使用；默认不生成。"""
    twin = _twin(bone) if mirror else None
    part = _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, False, uv)
    STATE['parts'] += 1
    if twin is None:
        return part
    other = _place(twin, shape, size, offset, rotation, material, name and name + '_mirror', segments, profile, depth, smooth, True, uv)
    STATE['parts'] += 1
    return part, other
