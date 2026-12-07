import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { playReplay, runMatch, MODES, DEFAULT_RULES, LATEST_RULES, R06, knockdownFrames, rulesOf } from '../src';
import { duel, duel6 } from './helpers';

const a = makeTestFighter('a');
const b = makeTestFighter('b');
const idle = () => [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }] as const;

describe('rules-0.6 版本贯通', () => {
  it('缺省仍是 rules-0.5，世界和角色都带版本', () => {
    expect(DEFAULT_RULES).toBe('rules-0.5');
    expect(LATEST_RULES).toBe('rules-0.6');
    const w = duel();
    expect(w.rules).toBe('rules-0.5');
    expect(w.fighters[0].rules).toBe('rules-0.5');
    const w6 = duel6();
    expect(w6.rules).toBe('rules-0.6');
    expect(w6.fighters[1].rules).toBe('rules-0.6');
  });
  it('新状态追加在 MODES 末尾，旧状态的序号不变', () => {
    expect(MODES.indexOf('win')).toBe(19);
    expect(MODES.slice(20)).toEqual(['rise', 'roll']);
  });
  it('runMatch 按 opts.rules 记录版本，playReplay 按回放版本重放', () => {
    const r5 = runMatch(a, b, idle, { maxFrames: 300 }).replay;
    expect(r5.rules).toBe('rules-0.5');
    const r6 = runMatch(a, b, idle, { maxFrames: 300, rules: 'rules-0.6' }).replay;
    expect(r6.rules).toBe('rules-0.6');
    expect(playReplay(a, b, r6).checkpoints).toEqual(r6.checkpoints);
    // 同样的输入，两套规则的世界哈希不同（0.6 带标记），0.5 的哈希不受新字段影响
    expect(r6.checkpoints[0]).not.toBe(r5.checkpoints[0]);
  });
  it('倒地帧数按版本取', () => {
    expect(knockdownFrames('rules-0.5', 'soft')).toBe(20);
    expect(knockdownFrames('rules-0.5', 'hard')).toBe(40);
    expect(knockdownFrames('rules-0.6', 'soft')).toBe(R06.knockdown.soft);
    expect(knockdownFrames('rules-0.6', 'hard')).toBe(R06.knockdown.hard);
  });
});

describe('rulesOf：按回放记录的版本选模拟规则', () => {
  it('rules-0.6 走 0.6，其余兼容版本都走 0.5', () => {
    expect(rulesOf('rules-0.6')).toBe('rules-0.6');
    for (const r of ['rules-0.3', 'rules-0.4', 'rules-0.5']) expect(rulesOf(r)).toBe('rules-0.5');
  });
});
