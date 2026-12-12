"""在 Blender 内运行 arena_kit 的全部单元测试：blender -b --factory-startup --python-exit-code 1 --python tests/run.py"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pattern = 'test_%s.py' % argv[0] if argv else 'test_*.py'
suite = unittest.defaultTestLoader.discover(HERE, pattern=pattern)
result = unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
