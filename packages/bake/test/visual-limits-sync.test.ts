import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { VISUAL_LIMITS } from '../src/visual';

// Blender 导出前的预检（arena_kit/export.py）抄了一份外形限值，必须与烘焙校验一致
const EXPORT_PY = new URL('../../blender-kit/arena_kit/export.py', import.meta.url);

describe('外形限值同步', () => {
  it('export.py 的 MAX_* 与 VISUAL_LIMITS 一致', () => {
    const src = readFileSync(EXPORT_PY, 'utf8');
    const read = (name: string) => Number(new RegExp(`^${name} = ([0-9]+)$`, 'm').exec(src)?.[1]);
    expect(read('MAX_TEXTURES')).toBe(VISUAL_LIMITS.maxTextures);
    expect(read('MAX_TEXTURE_SIZE')).toBe(VISUAL_LIMITS.maxTextureSize);
    expect(read('MAX_TRIANGLES')).toBe(VISUAL_LIMITS.maxTriangles);
  });
});
