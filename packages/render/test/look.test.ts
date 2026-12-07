import { afterEach, describe, expect, it } from 'vitest';
import { currentLook, DEFAULT_LOOK, LOOKS, parseLook, setLook } from '../src/look';

afterEach(() => setLook(DEFAULT_LOOK));

describe('画面风格', () => {
  it('classic 等于现状的数值', () => {
    const c = LOOKS.classic;
    expect([c.hemi, c.sun, c.rim, c.metalCap, c.exposure]).toEqual([0.55, 0.9, 0.45, 0.75, 1]);
    expect(c.toneMapping).toBe(false);
    expect(c.environment).toBe(0);
    expect(c.ssao).toBe(false);
    expect(c.bloom).toBeNull();
    expect(c.outline).toBeNull();
  });
  it('拍板前默认仍是 classic', () => {
    expect(DEFAULT_LOOK).toBe('classic');
    expect(currentLook().id).toBe('classic');
  });
  it('pbr 打开环境贴图、色调映射，不压金属度', () => {
    const p = LOOKS.pbr;
    expect(p.environment).toBeGreaterThan(0);
    expect(p.toneMapping).toBe(true);
    expect(p.metalCap).toBe(1);
  });
  it('toon 有描边、没有环境贴图', () => {
    expect(LOOKS.toon.outline).not.toBeNull();
    expect(LOOKS.toon.environment).toBe(0);
  });
  it('parseLook：合法值原样返回，非法值和空值退回默认', () => {
    expect(parseLook('pbr')).toBe('pbr');
    expect(parseLook('toon')).toBe('toon');
    expect(parseLook('abc')).toBe(DEFAULT_LOOK);
    expect(parseLook('constructor')).toBe(DEFAULT_LOOK);
    expect(parseLook('__proto__')).toBe(DEFAULT_LOOK);
    expect(parseLook(null)).toBe(DEFAULT_LOOK);
    expect(parseLook(undefined)).toBe(DEFAULT_LOOK);
  });
  it('setLook 改变 currentLook', () => {
    setLook('pbr');
    expect(currentLook().id).toBe('pbr');
  });
});
