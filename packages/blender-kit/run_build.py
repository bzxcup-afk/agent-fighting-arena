"""Blender 构建入口：在干净场景里建标准骨架，执行角色的 build.py，再导出。

用法：blender -b --factory-startup --python-exit-code 1 --python run_build.py -- <角色目录> <输出目录>
"""
import json
import os
import runpy
import sys

KIT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, KIT)

import bpy  # noqa: E402
import arena_kit as kit  # noqa: E402


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(argv) != 2:
        raise SystemExit('用法: blender -b --python run_build.py -- <角色目录> <输出目录>')
    fighter_dir, out_dir = argv
    if tuple(bpy.app.version[:2]) != (4, 5):
        raise SystemExit('需要 Blender 4.5 LTS，当前为 ' + bpy.app.version_string)
    kit.reset()
    kit.new_fighter(kit.body_from_dir(fighter_dir), **kit.rig_from_dir(fighter_dir))
    runpy.run_path(os.path.join(fighter_dir, 'build.py'), init_globals={'kit': kit}, run_name='__arena_build__')
    meta = kit.export(out_dir)
    print('ARENA_BUILD_OK ' + json.dumps({'defaults': meta['defaults'], 'defaultBody': meta['defaultBody']}))


main()
