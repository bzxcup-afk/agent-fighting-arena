"""agent-kit 的 Blender 会话服务器：逐行读取 JSON 请求，在与 build.py 相同的环境里执行，输出 ARENA_RPC 行。

用法：blender -b --factory-startup --python session_server.py -- <arena_kit 所在目录>
"""
import contextlib
import io
import json
import os
import runpy
import sys
import traceback

KIT_DIR = sys.argv[sys.argv.index('--') + 1]
sys.path.insert(0, KIT_DIR)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import arena_kit as kit  # noqa: E402

OUT = sys.__stdout__
G = {}


def send(obj):
    # 先换行：Blender 的 C 层输出（如 "Saved: ..."）可能没有换行，协议行不能粘在它后面
    # ensure_ascii=True：中文 Windows 上管道的编码不一定是 UTF-8，转义后只剩 ASCII
    OUT.write('\nARENA_RPC ' + json.dumps(obj, ensure_ascii=True) + '\n')
    OUT.flush()


def fresh(fighter_dir=None):
    kit.reset()
    kit.new_fighter(kit.body_from_dir(fighter_dir) if fighter_dir else None)
    G.clear()
    G.update({'kit': kit, 'bpy': bpy, '__name__': '__arena_session__'})


def run(fn):
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            data = fn()
        return {'ok': True, 'stdout': buf.getvalue()[-20000:], 'error': None, **({'data': data} if data else {})}
    except BaseException:  # noqa: BLE001 —— 用户代码的任何异常都要返回，不能让服务器退出
        return {'ok': False, 'stdout': buf.getvalue()[-20000:], 'error': traceback.format_exc()[-8000:]}


VIEWS = {  # 机位：相机位置（米），都看向骨架中心 (0, 0, 0.95)
    'front': (4.0, 0.0, 1.2), 'side': (0.0, -4.0, 1.2), 'back': (-4.0, 0.0, 1.2), 'three_quarter': (3.0, -3.0, 1.6),
}


def render(path, view='three_quarter', action=None, frame=1, size=640, target=None, distance=0.8):
    scene = bpy.context.scene
    arm = kit.armature()
    if action:
        act = bpy.data.actions.get(action)
        if act is None:
            raise ValueError('没有动作 %s；现有动作：%s' % (action, ', '.join(a.name for a in bpy.data.actions)))
        arm.animation_data_create()
        arm.animation_data.action = act
    scene.frame_set(int(frame))
    cam = bpy.data.objects.get('__arena_view_cam')
    if cam is None:
        cam = bpy.data.objects.new('__arena_view_cam', bpy.data.cameras.new('__arena_view_cam'))
        scene.collection.objects.link(cam)
    if view not in VIEWS:
        raise ValueError('机位只能是：' + ', '.join(VIEWS))
    position = Vector(VIEWS[view])
    center = Vector((0.0, 0.0, 0.95))
    if target is not None:
        bone = arm.pose.bones.get(target)
        if bone is None:
            available = ', '.join(b.name for b in arm.pose.bones)
            raise ValueError('没有骨骼 %s；可用：%s' % (target, available))
        if not 0.3 <= distance <= 3:
            raise ValueError('distance 要在 0.3–3 米之间')
        direction = (position - center).normalized()
        center = arm.matrix_world @ bone.head
        position = center + direction * distance
    cam.location = position
    cam.rotation_euler = (center - position).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 50
    scene.camera = cam
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.color_type = 'MATERIAL'
    for m in bpy.data.materials:
        if m.use_nodes and m.node_tree and 'Principled BSDF' in m.node_tree.nodes:
            c = m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
            m.diffuse_color = (c[0], c[1], c[2], c[3])
    scene.render.resolution_x = scene.render.resolution_y = int(size)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path, check_existing=False)
    try:
        w, h = img.size[0], img.size[1]
        idx = ((h // 2) * w + (w // 2)) * img.channels
        center = [round(float(v), 4) for v in img.pixels[idx:idx + 3]]
    finally:
        bpy.data.images.remove(img)
    return {'path': path, 'center': center}


def main():
    if tuple(bpy.app.version[:2]) != (4, 5):
        send({'id': 0, 'ok': False, 'error': '需要 Blender 4.5 LTS，当前为 ' + bpy.app.version_string})
        return
    fresh()
    send({'id': 0, 'ok': True, 'ready': True})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = json.loads(line)
        op = req.get('op')
        if op == 'exec':
            res = run(lambda: exec(compile(req['code'], '<blender_exec>', 'exec'), G))
        elif op == 'reset':
            res = run(lambda: fresh(req.get('dir')))
        elif op == 'load':
            res = run(lambda: (fresh(req['dir']), runpy.run_path(os.path.join(req['dir'], 'build.py'), init_globals={'kit': kit}, run_name='__arena_build__'), None)[-1])
        elif op == 'render':
            res = run(lambda: render(
                req['path'], req.get('view', 'three_quarter'), req.get('action'),
                req.get('frame', 1), req.get('size', 640), req.get('target'), req.get('distance', 0.8),
            ))
        else:
            res = {'ok': False, 'stdout': '', 'error': '未知操作 %s' % op}
        send({'id': req['id'], **res})


main()
