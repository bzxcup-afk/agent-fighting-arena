import { describe, expect, it } from 'vitest';
import { buildArcadeLadder, type CgFighterCard } from '../src/cg-arcade';

const sampleRoster: CgFighterCard[] = [
  { id: 'iron-tide', nameEn: 'Iron Tide', nameZh: '铁潮', model: 'Claude Opus 5.5', taglineEn: '', taglineZh: '', portrait: './portraits/iron-tide.png', base: './fighters/iron-tide/', files: ['brain.js'], bossTier: true },
  { id: 'sunken-bell', nameEn: 'Sunken Bell', nameZh: '沉钟', model: 'GPT-6.2 Astra', taglineEn: '', taglineZh: '', portrait: './portraits/sunken-bell.png', base: './fighters/sunken-bell/', files: ['brain.js'], bossTier: true },
  { id: 'storm-vajra', nameEn: 'Storm Vajra', nameZh: '苍雷', model: 'Gemini 4 Neon', taglineEn: '', taglineZh: '', portrait: './portraits/storm-vajra.png', base: './fighters/storm-vajra/', files: ['brain.js'] },
  { id: 'raiga', nameEn: 'Raiga', nameZh: '雷牙', model: 'Claude Sonnet 5.5', taglineEn: '', taglineZh: '', portrait: './portraits/raiga.png', base: './fighters/raiga/', files: ['brain.js'] },
  { id: 'volt-striker', nameEn: 'Volt-Striker', nameZh: '震岳', model: 'Gemini 4 Hydrogen', taglineEn: '', taglineZh: '', portrait: './portraits/volt-striker.png', base: './fighters/volt-striker/', files: ['brain.js'] },
  { id: 'azure-heron', nameEn: 'Azure Heron', nameZh: '苍鹭', model: 'MiniMax M4', taglineEn: '', taglineZh: '', portrait: './portraits/azure-heron.png', base: './fighters/azure-heron/', files: ['brain.js'], bossTier: true },
];

describe('buildArcadeLadder', () => {
  it('生成 5 关渐进难度街机阶梯，且不包含玩家自己', () => {
    const ladder = buildArcadeLadder(sampleRoster, 'iron-tide');
    expect(ladder).toHaveLength(5);
    expect(ladder.every(s => s.opponent.id !== 'iron-tide')).toBe(true);
    // 前 3 关是通用 AI，后 2 关切换为模型原生 brain.js
    expect(ladder[0]!.brain).toMatch(/^generic:/);
    expect(ladder[1]!.brain).toMatch(/^generic:/);
    expect(ladder[2]!.brain).toMatch(/^generic:/);
    expect(ladder[3]!.brain).toBe('self');
    expect(ladder[4]!.brain).toBe('self');
    // 最终 Boss 必须来自 bossTier，且标准延迟 10 帧
    expect(ladder[4]!.opponent.bossTier).toBe(true);
    expect(ladder[4]!.delay).toBe(10);
  });
});
