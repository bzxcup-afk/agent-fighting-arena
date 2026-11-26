import { describe, it, expect } from 'vitest';
import { findBlender, runBlender, KIT_TESTS } from '../../src/blender';

const blender = findBlender();

describe.skipIf(!blender)('arena_kit（在 Blender 4.5 内运行）', () => {
  it('Python 单元测试全部通过', () => {
    const r = runBlender(blender!, ['--python', KIT_TESTS]);
    expect(r.status, (r.stdout + r.stderr).slice(-4000)).toBe(0);
  });
});
