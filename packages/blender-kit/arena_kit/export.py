import json
import os

import bpy

from .defaults import COMMON, DEFAULT_ACTIONS, use_default_body
from .pose import make_action
from .skeleton import SKELETON, armature
from .state import STATE


def author_meshes():
    """实际会导出、挂在骨架上的作者网格（不论用 kit.add_part 还是直接用 bpy 创建），不含默认人偶。"""
    arm = armature()
    return [o for o in bpy.data.objects
            if o.type == 'MESH' and o.parent == arm and not o.name.startswith('default_')]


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
        actions[act.name] = {
            'start': int(act.frame_range[0]),
            'end': int(act.frame_range[1]),
            'markers': {m.name: int(m.frame) for m in act.pose_markers},
        }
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
