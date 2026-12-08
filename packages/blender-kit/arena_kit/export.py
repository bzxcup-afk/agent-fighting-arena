import json
import os

import bmesh
import bpy

from .defaults import COMMON, DEFAULT_ACTIONS, use_default_body
from .modifiers import _triangle_count
from .pose import make_action
from .skeleton import SKELETON, armature
from .state import STATE

MAX_TEXTURES = 4
MAX_TEXTURE_SIZE = 2048
MAX_TRIANGLES = 20000


def author_meshes():
    """实际会导出、挂在骨架上的作者网格（不论用 kit.add_part 还是直接用 bpy 创建），不含默认人偶。"""
    arm = armature()
    return [o for o in bpy.data.objects
            if o.type == 'MESH' and o.parent == arm and not o.name.startswith('default_')]


def _check_skins():
    """作者蒙皮网格（带 Armature 修改器）的顶点组必须都是骨架里的骨骼、每个顶点都要有权重，否则导出的模型会有顶点飞到原点。"""
    bones = set(armature().data.bones.keys())
    for obj in author_meshes():
        if not any(m.type == 'ARMATURE' for m in obj.modifiers):
            continue
        bad = [g.name for g in obj.vertex_groups if g.name not in bones]
        if bad:
            raise ValueError('%s：顶点组 %s 不是骨架里的骨骼。蒙皮只能绑标准骨骼（翅膀、尾巴要先在 manifest.json 的 body 里启用），删掉这些顶点组或改成骨骼名' % (obj.name, ', '.join(bad)))
        for v in obj.data.vertices:
            if sum(g.weight for g in v.groups) <= 0:
                raise ValueError('%s：第 %d 个顶点没有权重。蒙皮网格的每个顶点都要绑到至少一根骨骼' % (obj.name, v.index))


def _check_before_export():
    meshes = author_meshes()
    for obj in meshes:
        left = [m.name for m in obj.modifiers if m.type != 'ARMATURE']
        if left:
            raise ValueError('%s：修改器 %s 不会被导出。先调用 kit.apply_modifiers(obj)，或删掉它'
                             % (obj.name, ', '.join(left)))

    images = set()
    for obj in meshes:
        for slot in obj.material_slots:
            if slot.material and slot.material.node_tree:
                images.update(node.image for node in slot.material.node_tree.nodes
                              if node.type == 'TEX_IMAGE' and node.image)
    if len(images) > MAX_TEXTURES:
        raise ValueError('用到了 %d 张贴图（%s），上限 %d 张。把几种图案合并成同一张图集'
                         % (len(images), ', '.join(sorted(image.name for image in images)), MAX_TEXTURES))
    for image in sorted(images, key=lambda image: image.name):
        if max(image.size) > MAX_TEXTURE_SIZE:
            raise ValueError('贴图 %s 的尺寸是 %d×%d，每边上限 %d 像素'
                             % (image.name, image.size[0], image.size[1], MAX_TEXTURE_SIZE))

    counts = [(_triangle_count(obj), obj.name) for obj in meshes]
    total = sum(count for count, _ in counts)
    if total > MAX_TRIANGLES:
        top = '、'.join('%s %d' % (name, count) for count, name in sorted(counts, reverse=True)[:3])
        raise ValueError('三角面合计 %d，上限 %d。最贵的部件：%s' % (total, MAX_TRIANGLES, top))


def _face_key(face):
    """面的规范键：顶点序号轮换到最小者打头（保持绕向），再接上原始环序、材质号做平局裁决。"""
    vs = [v.index for v in face.verts]
    k = vs.index(min(vs))
    return (tuple(vs[k:] + vs[:k]), tuple(vs), face.material_index)


def _sort_by(seq, key):
    """BMElemSeq.sort 只收数值键：先按元组键算出名次，再按名次排。"""
    seq.index_update()
    items = list(seq)
    rank = [0] * len(items)
    for r, i in enumerate(sorted(range(len(items)), key=lambda i: key(items[i]))):
        rank[i] = r
    seq.sort(key=lambda e: rank[e.index])


def canonicalize_meshes():
    """把场景里每个网格的面、边排成只取决于几何的顺序。

    bmesh 的 spin / create_uvsphere 等算子在 C 层按指针哈希遍历，产出的面顺序随堆地址变化
    （每次启动都不同，Linux 容器里尤甚；与线程数、PYTHONHASHSEED 无关）。顶点顺序是稳定的，
    但面顺序决定导出的三角形顺序；glTF 导出器又会把字节相同的索引数组合并成同一个访问器，
    于是哪些部件共用索引、访问器怎么编号都跟着变，GLB 无法逐字节复现。导出前排好序即可。
    """
    seen = set()
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or obj.data.name in seen:
            continue
        seen.add(obj.data.name)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.verts.index_update()
        _sort_by(bm.faces, _face_key)
        _sort_by(bm.edges, lambda e: (tuple(sorted(v.index for v in e.verts)),))
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()


def finalize():
    """补齐通用动作；作者没有任何部件时套默认人偶。返回用了默认版本的动作名。"""
    used = []
    for name in COMMON:
        if bpy.data.actions.get(name) is None:
            length, keys = DEFAULT_ACTIONS[name]
            make_action(name, length, keys)
            used.append(name)
    if not author_meshes() and not STATE['default_body']:
        use_default_body()
    return used


def export(out_dir):
    """写出 fighter.glb 和 anim.json（动作帧范围与标记），返回 meta。"""
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.fps = 60  # 烘焙器按 60 fps 采样，导出前强制锁定
    scene.render.fps_base = 1.0
    used = finalize()
    obj = armature()
    _check_skins()
    _check_before_export()
    canonicalize_meshes()
    obj.animation_data.use_nla = True
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out_dir, 'fighter.glb'), export_format='GLB', use_selection=False,
        export_yup=True, export_apply=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_frame_step=1, export_anim_slide_to_zero=True,
        export_optimize_animation_size=False, export_def_bones=False, export_skins=True,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False)
    obj.animation_data.use_nla = False
    actions = {}
    for act in bpy.data.actions:
        entry = {
            'start': int(act.frame_range[0]),
            'end': int(act.frame_range[1]),
            'markers': {m.name: int(m.frame) for m in act.pose_markers},
        }
        if 'arena_keys' in act:
            entry['keys'] = int(act['arena_keys'])
        actions[act.name] = entry
    meta = {
        'fps': 60,
        'skeleton': SKELETON['id'],
        'blender': bpy.app.version_string,
        'defaultBody': STATE['default_body'],
        'defaults': used,
        'parts': len(author_meshes()),
        'actions': actions,
    }
    with open(os.path.join(out_dir, 'anim.json'), 'w', encoding='utf-8') as fh:
        json.dump(meta, fh, indent=2, sort_keys=True, ensure_ascii=False)
    return meta
