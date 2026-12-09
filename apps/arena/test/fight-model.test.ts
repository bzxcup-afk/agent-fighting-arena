import { describe, it, expect } from 'vitest';
import { LATEST_RULES } from '@arena/sim';
import { CTL_LABEL, CTLS, FIGHT_RULES, fightUrl, humanSides, isLive, legacyHuman, parseFight, pickKey, type FightState } from '../src/fight-model';

const q = (s: string) => new URLSearchParams(s);
const base: FightState = { p1: 's1-champion:deepseek-a1', p2: 'iron-tide', p1ctl: 'human', p2ctl: 'self', seed: '', stage: 'meridian-court', rules: LATEST_RULES };

describe('fight-model', () => {
  it('每种控制方式都有中文名', () => {
    expect(CTLS.map(c => CTL_LABEL[c])).toEqual(['玩家（键盘）', '自带 AI', '通用 AI · 均衡', '通用 AI · 压制', '通用 AI · 远程', '通用 AI · 反击']);
  });

  it('缺省：P1 玩家、P2 自带 AI、种子空', () => {
    expect(parseFight(q('mode=fight'))).toEqual({ p1: '', p2: '', p1ctl: 'human', p2ctl: 'self', seed: '', stage: 'meridian-court', rules: LATEST_RULES });
  });

  it('网址往返：带冒号的角色键原样回来', () => {
    const s = { ...base, p2ctl: 'generic:zoner', seed: '42' };
    const url = fightUrl(s);
    expect(url.startsWith('?mode=fight&')).toBe(true);
    expect(parseFight(q(url.slice(1)))).toEqual(s);
  });

  it('live 网址多一个 live=1；空种子不写进网址', () => {
    const url = fightUrl(base, true);
    expect(q(url.slice(1)).get('live')).toBe('1');
    expect(q(url.slice(1)).has('seed')).toBe(false);
  });

  it('选人和开打均保留网址明确指定的画面风格', () => {
    const keep = q('mode=fight&look=pbr');
    expect(q(fightUrl(base, false, keep)).get('look')).toBe('pbr');
    expect(q(fightUrl(base, true, keep)).get('look')).toBe('pbr');
  });

  it('规则：缺省最新且不写进网址；指定旧版本往返；未知版本退回最新；选项新的在前', () => {
    expect(q(fightUrl(base).slice(1)).has('rules')).toBe(false);
    const s = { ...base, rules: 'rules-0.7' as const };
    expect(q(fightUrl(s).slice(1)).get('rules')).toBe('rules-0.7');
    expect(parseFight(q(fightUrl(s).slice(1)))).toEqual(s);
    expect(parseFight(q('mode=fight&rules=rules-9')).rules).toBe(LATEST_RULES);
    expect(FIGHT_RULES[0]).toBe(LATEST_RULES);
    expect(FIGHT_RULES).toContain('rules-0.5');
  });

  it('未知控制方式退回缺省', () => {
    expect(parseFight(q('mode=fight&p1ctl=bogus&p2ctl=human'))).toMatchObject({ p1ctl: 'human', p2ctl: 'human' });
  });

  it('旧对战台网址：mode=duel 两边默认自带 AI，p1brain/p2brain 映射成控制方式', () => {
    expect(parseFight(q('mode=duel&p1=a&p2=b&p1brain=generic:zoner'))).toEqual({ p1: 'a', p2: 'b', p1ctl: 'generic:zoner', p2ctl: 'self', seed: '', stage: 'meridian-court', rules: LATEST_RULES });
  });

  it('只有 P2 是玩家时只有 P2 走键盘', () => {
    const s = { ...base, p1ctl: 'self', p2ctl: 'human' };
    expect(humanSides(s)).toEqual([false, true]);
    expect(isLive(s)).toBe(true);
    expect(isLive({ ...base, p1ctl: 'self' })).toBe(false);
  });

  it('旧 local / cpu / watch 对应的玩家方', () => {
    expect(legacyHuman('local')).toEqual([true, true]);
    expect(legacyHuman('cpu')).toEqual([true, false]);
    expect(legacyHuman('watch')).toEqual([false, false]);
  });

  it('pickKey：不存在的键退回缺省', () => {
    const keys = new Set(['a', 'c:b']);
    expect(pickKey('c:b', keys, 'a')).toBe('c:b');
    expect(pickKey('gone', keys, 'a')).toBe('a');
    expect(pickKey(null, keys, 'a')).toBe('a');
  });
  it('录视频用的 hidenav、场景 stage 在改写网址时保留', () => {
    const url = fightUrl({ ...base, stage: 'lantern-quay' }, true, q('mode=fight&hidenav=1&stage=practice&p1ctl=self'));
    expect(q(url.slice(1)).get('hidenav')).toBe('1');
    expect(q(url.slice(1)).get('stage')).toBe('lantern-quay');
    expect(parseFight(q(url.slice(1))).stage).toBe('lantern-quay');
    expect(parseFight(q('stage=gone')).stage).toBe('practice');
    expect(q(fightUrl(base, false, q('mode=fight')).slice(1)).has('hidenav')).toBe(false);
  });
});
