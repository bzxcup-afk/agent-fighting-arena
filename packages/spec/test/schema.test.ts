import { describe, it, expect } from 'vitest';
import { movesFileSchema, framesFileSchema } from '../src/schema';
import { isNormal, isSpecial, ALL_SLOTS } from '../src/slots';

const strike = {
  block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 100 }],
  damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};

describe('槽位', () => {
  it('共 8 个槽位，普通技与必杀可区分', () => {
    expect(ALL_SLOTS).toEqual(['5L', '5H', '2L', 'j.H', '5SP', '6SP', '2SP', 'super']);
    expect(isNormal('j.H')).toBe(true);
    expect(isSpecial('6SP')).toBe(true);
    expect(isSpecial('super')).toBe(false);
  });
});

describe('moves.json Schema', () => {
  it('接受合法的打击招式', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': strike } });
    expect(r.success).toBe(true);
  });
  it('拒绝非法段位，并给出路径', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': { ...strike, guard: 'middle' } } });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]!.path).toEqual(['moves', '5L', 'guard']);
  });
  it('拒绝未知字段（strict）', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': { ...strike, laser: true } } });
    expect(r.success).toBe(false);
  });
  it('飞行道具积木必须带 projectile 参数', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5SP': { ...strike, block: 'projectile' } } });
    expect(r.success).toBe(false);
  });
  it('飞行道具可以指定生成挂点 from', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5SP': {
      ...strike, block: 'projectile', attackParts: [],
      projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1, from: 'weapon_R_tip' },
    } } });
    expect(r.success).toBe(true);
  });
  it('拒绝未知槽位', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5M': strike } });
    expect(r.success).toBe(false);
  });
});

describe('frames.json Schema', () => {
  it('接受合法的烘焙帧表', () => {
    const r = framesFileSchema.safeParse({
      specVersion: '0.3', glbHash: 'abc',
      moves: { '5L': { startup: 8, active: 1, recovery: 12, hit: [[{ x: 600, y: 1300, r: 100 }]], hurtExt: [], lEff: 700, windup: { angleDeg: 40, travel: 200 } } },
    });
    expect(r.success).toBe(true);
  });
  it('拒绝非整数坐标', () => {
    const r = framesFileSchema.safeParse({
      specVersion: '0.3', glbHash: 'abc',
      moves: { '5L': { startup: 8, active: 1, recovery: 12, hit: [[{ x: 600.5, y: 1300, r: 100 }]], hurtExt: [], lEff: 700, windup: { angleDeg: 40, travel: 200 } } },
    });
    expect(r.success).toBe(false);
  });
});
