import { describe, it, expect } from 'vitest';
import { bodyStats, toBody } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { playReplay, runMatch, RULES_VERSION } from '../src';

const idle = () => [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }] as const;
const a = makeTestFighter('a');
const b = makeTestFighter('b');

describe('赛季切换', () => {
  it('新回放标 rules-0.5；rules-0.4 的回放同样照常重放（模拟没变，只是观测规则变了）', () => {
    expect(RULES_VERSION).toBe('rules-0.5');
    const { replay } = runMatch(a, b, idle, { maxFrames: 600 });
    expect(replay.rules).toBe('rules-0.5');
    expect(playReplay(a, b, { ...replay, rules: 'rules-0.4' }).checkpoints).toEqual(replay.checkpoints);
  });
  it('rules-0.3 的回放：双方标准体型时照常重放，检查点一致', () => {
    const { replay } = runMatch(a, b, idle, { maxFrames: 600 });
    expect(playReplay(a, b, { ...replay, rules: 'rules-0.3' }).checkpoints).toEqual(replay.checkpoints);
  });
  it('rules-0.3 的回放配带体型的角色：拒绝', () => {
    const body = toBody({ height: 1.1 });
    const t = { ...makeTestFighter('t'), body, stats: bodyStats(body) };
    const { replay } = runMatch(t, b, idle, { maxFrames: 120 });
    expect(() => playReplay(t, b, { ...replay, rules: 'rules-0.3' })).toThrow(/rules-0\.3.*体型/);
  });
  it('只带尾巴（旋钮标准）的角色：rules-0.3 回放仍可重放（尾巴不改任何公共属性）', () => {
    const body = toBody({ tail: true });
    const t = { ...makeTestFighter('t'), body, stats: bodyStats(body) };
    const { replay } = runMatch(t, b, idle, { maxFrames: 120 });
    expect(() => playReplay(t, b, { ...replay, rules: 'rules-0.3' })).not.toThrow();
  });
  it('未知规则版本：拒绝', () => {
    const { replay } = runMatch(a, b, idle, { maxFrames: 60 });
    expect(() => playReplay(a, b, { ...replay, rules: 'rules-0.2' })).toThrow(/不一致/);
  });
});
