import { afterEach, describe, it, expect } from 'vitest';
import { SKELETON, toGltf } from '../src/skeleton';
import { findBlender } from '../src/blender';

describe('标准骨架', () => {
  it('26 根骨骼，父骨骼总是先于子骨骼出现', () => {
    expect(SKELETON.id).toBe('arena-humanoid-1');
    expect(SKELETON.bones).toHaveLength(26);
    const seen = new Set<string>();
    for (const b of SKELETON.bones) {
      if (b.parent) expect(seen.has(b.parent)).toBe(true);
      seen.add(b.name);
    }
  });
  it('只有武器末端可以调整', () => {
    expect(SKELETON.bones.filter(b => b.movable).map(b => b.name)).toEqual(['weapon_L_tip', 'weapon_R_tip']);
  });
  it('Blender 坐标 (x, y, z) 转换为 glTF (x, z, -y)', () => {
    expect(toGltf([1, 2, 3])).toEqual([1, 3, -2]);
  });
});

describe('findBlender', () => {
  const saved = process.env.ARENA_BLENDER;
  afterEach(() => { if (saved === undefined) delete process.env.ARENA_BLENDER; else process.env.ARENA_BLENDER = saved; });
  it('ARENA_BLENDER 指向不存在的文件时返回 null，不回退到默认路径', () => {
    process.env.ARENA_BLENDER = 'Z:/no/such/blender.exe';
    expect(findBlender()).toBeNull();
  });
});
