"""kit.import_pmx：把外部 PMX 模型导入为绑定到 arena 骨架的蒙皮网格（showcase 档）。"""
import json
import os

import bpy
import numpy as np

from .decor import MAX_DECOR_BONES, add_decor_chain
from .pmx import read_pmx
from .pmx_fit import fit
from .skeleton import armature
from .state import STATE

PBR_MAPS = ('normal', 'orm', 'emissive')


def _find(base_dir, rel):
    """按 PMX 里的相对路径找文件：分隔符统一成 /，每一级目录、文件名大小写不敏感。找不到返回 None。"""
    cur = base_dir
    for part in rel.replace('\\', '/').split('/'):
        if part in ('', '.'):
            continue
        if not os.path.isdir(cur):
            return None
        entries = os.listdir(cur)
        if part in entries:
            cur = os.path.join(cur, part)
            continue
        hit = next((n for n in sorted(entries) if n.casefold() == part.casefold()), None)
        if hit is None:
            return None
        cur = os.path.join(cur, hit)
    return cur if os.path.isfile(cur) else None


def _image(path, max_size, non_color, cache):
    key = (path, non_color)
    if key in cache:
        return cache[key]
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    w, h = img.size
    if max(w, h) > max_size:
        k = max_size / max(w, h)
        img.scale(max(1, int(w * k)), max(1, int(h * k)))
        img.pack()
    cache[key] = img
    return img


def _has_alpha(img):
    if img.channels < 4:
        return False
    buf = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(buf)
    return bool((buf[3::4] < 0.999).any())


def _material(index, pm, base_path, pbr_paths, max_size, cache):
    mat = bpy.data.materials.new('pmx_%02d_%s' % (index, pm.name))
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.6
    if base_path:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = _image(base_path, max_size, False, cache)
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if _has_alpha(tex.image):
            # 用 Round 节点做 alpha 裁剪：glTF 导出成 MASK，免得半透明排序问题
            rnd = nt.nodes.new('ShaderNodeMath')
            rnd.operation = 'ROUND'
            nt.links.new(tex.outputs['Alpha'], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs['Alpha'])
    else:
        bsdf.inputs['Base Color'].default_value = tuple(pm.diffuse[:3]) + (1.0,)
    if 'normal' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['normal'], max_size, True, cache)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(t.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'orm' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['orm'], max_size, True, cache)
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    if 'emissive' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['emissive'], max_size, False, cache)
        nt.links.new(t.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 0.6
    return mat


def import_pmx(path, max_texture=2048, pbr=PBR_MAPS, segments=3, max_decor=MAX_DECOR_BONES, stiffness=120.0, damping=12.0):
    """导入 PMX：重绑定到当前骨架、生成装饰骨链、建材质（底色 + 可选 PBR），返回拟合报告。
    只能在 manifest.json 的 visualProfile 为 showcase 的角色里用。"""
    if STATE.get('profile') != 'showcase':
        raise ValueError('kit.import_pmx 只能在 manifest.json 的 visualProfile 为 showcase 的角色里用')
    if not isinstance(max_texture, int) or max_texture < 1:
        raise ValueError('PMX 贴图边长上限须为正整数')
    pbr = tuple(pbr)
    if any(name not in PBR_MAPS for name in pbr):
        raise ValueError('PMX 的 PBR 贴图只支持 normal、orm、emissive')
    arm = armature()
    model = read_pmx(path)
    target = {b.name: (tuple(b.head_local), tuple(b.tail_local)) for b in arm.data.bones}
    res = fit(model, target, segments=segments, max_decor=max_decor)
    for c in res.decor:
        add_decor_chain(c.name, c.parent, c.points, stiffness, damping)

    # 面：跳过退化三角形，材质号逐面对齐
    tris, mat_idx, start = [], [], 0
    for k, pm in enumerate(model.materials):
        for t in range(start, start + pm.triangles):
            f = model.faces[3 * t:3 * t + 3]
            if len(f) == 3 and len(set(f)) == 3:
                # PMX 左手系转右手系时反转绕序，保持面朝向与变换后的法线一致。
                tris.append((f[0], f[2], f[1]))
                mat_idx.append(k)
        start += pm.triangles
    mesh = bpy.data.meshes.new('pmx_body')
    mesh.from_pydata(res.positions, [], tris, shade_flat=False)
    uv = mesh.uv_layers.new(name='UVMap')
    loop_vi = [0] * len(mesh.loops)
    mesh.loops.foreach_get('vertex_index', loop_vi)
    flat = []
    for vi in loop_vi:
        u, v = model.vertices[vi].uv
        flat.extend((u, 1.0 - v))
    uv.uv.foreach_set('vector', flat)
    mesh.normals_split_custom_set_from_vertices(res.normals)
    mesh.update()

    base_dir = os.path.dirname(os.path.abspath(path))
    cache = {}
    for k, pm in enumerate(model.materials):
        rel = model.textures[pm.texture] if 0 <= pm.texture < len(model.textures) else None
        base = _find(base_dir, rel) if rel else None
        stem = os.path.splitext(os.path.basename(rel.replace('\\', '/')))[0] if rel else None
        pbr_paths = {}
        for m in pbr:
            hit = _find(base_dir, 'PBR/%s_%s.png' % (stem, m)) if stem else None
            if hit:
                pbr_paths[m] = hit
        mesh.materials.append(_material(k, pm, base, pbr_paths, max_texture, cache))
    mesh.polygons.foreach_set('material_index', mat_idx)

    ob = bpy.data.objects.new('pmx_body', mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    groups = {}
    for i, ws in enumerate(res.weights):
        for name, w in ws:
            g = groups.get(name) or ob.vertex_groups.new(name=name)
            groups[name] = g
            g.add([i], w, 'REPLACE')
    print('ARENA_PMX_REPORT ' + json.dumps(res.report, ensure_ascii=False, sort_keys=True))
    return res.report
